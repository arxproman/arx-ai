"""Fixed, causal daily direction rules. Long/short simulation, no order execution."""
import hashlib
import json
import math
import sqlite3
from .forward_log import record
import time
from datetime import datetime, timezone
from functools import lru_cache
from statistics import fmean, pstdev
from urllib.request import urlopen

from .analysis import _wilson_interval

PAIRS = {"bitcoin": "BTC_USDT", "ethereum": "ETH_USDT"}
DAY = 86400
COST = 0.003  # 10 bp fee and 5 bp slippage per side


def candles(rows, now):
    bars = []
    for row in rows:
        if len(row) != 8 or row[7] not in ("true", "false"):
            raise ValueError("Invalid Gate candle")
        t = int(row[0])
        if row[7] == "false" or t + DAY > now:
            continue
        o, h, l, c = map(float, (row[5], row[3], row[4], row[2]))
        if (t % DAY or not all(math.isfinite(x) and x > 0 for x in (o,h,l,c))
                or not l <= min(o,c) <= max(o,c) <= h
                or (bars and t != bars[-1][0] + DAY)):
            raise ValueError("Invalid or discontinuous OHLC")
        bars.append((t,o,h,l,c))
    if len(bars) < 400:
        raise ValueError("Insufficient history")
    return bars


@lru_cache(maxsize=4)
def _load(pair, bucket):
    url = "https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=" + pair + "&interval=1d&limit=1000"
    with urlopen(url, timeout=15) as response:
        return candles(json.loads(response.read(2000000)), time.time())


def direction(x):
    return int(x > 0) - int(x < 0)


def signals(bars):
    closes = [b[4] for b in bars]
    fast = slow = closes[0]
    examples = []
    weights = [0.0]*6
    training = {}
    records = []
    for i, price in enumerate(closes):
        fast += 2/13 * (price-fast)
        slow += 2/27 * (price-slow)
        if i < 21:
            continue
        window = closes[i-20:i]
        sigma = pstdev(window)
        z = (price-fmean(window))/sigma if sigma else 0
        trend = direction(fast-slow)
        revert = -direction(z) if abs(z) >= 2 else 0
        prior = bars[i-20:i]
        breakout = int(price > max(b[2] for b in prior)) - int(price < min(b[3] for b in prior))
        vector = tuple(math.log(price/closes[i-k])/math.sqrt(k) for k in (1,5,20))
        # Volume-weighted average price proxy and volume confirmation
        vol = float(bars[i][1]) if len(bars[i]) > 1 and bars[i][1] else 0.0
        vol_window = [float(bars[j][1]) if len(bars[j]) > 1 and bars[j][1] else 0.0 for j in range(max(0,i-19),i+1)]
        vol_avg = fmean(vol_window) if vol_window else 0.0
        vol_conf = 1 if vol > vol_avg * 1.2 else -1 if vol < vol_avg * 0.8 else 0
        # Volatility squeeze: narrow range after expansion
        hi_lo = [(b[3]-b[4])/b[4] for b in bars[max(0,i-19):i+1]]
        hi_lo_recent = hi_lo[-5:] if len(hi_lo) >= 5 else hi_lo
        hi_lo_prev = hi_lo[-10:-5] if len(hi_lo) >= 10 else hi_lo
        squeeze = 1 if hi_lo_recent and fmean(hi_lo_recent) < fmean(hi_lo_prev)*0.7 else -1 if hi_lo_recent and fmean(hi_lo_recent) > fmean(hi_lo_prev)*1.3 else 0
        # Money Flow Index proxy: typical price * volume, positive vs negative flow
        tp = (bars[i][2]+bars[i][3]+bars[i][4])/3  # typical price
        rmf = tp * vol
        pmf_sum = nmf_sum = 0.0
        for j in range(max(0,i-13),i+1):
            jtp = (bars[j][2]+bars[j][3]+bars[j][4])/3
            jrmf = jtp * (float(bars[j][1]) if len(bars[j]) > 1 and bars[j][1] else 0.0)
            if j > 0:
                jtp_prev = (bars[j-1][2]+bars[j-1][3]+bars[j-1][4])/3
                if jtp > jtp_prev: pmf_sum += jrmf
                elif jtp < jtp_prev: nmf_sum += jrmf
        mfi = 1 if rmf > 0 and pmf_sum/(pmf_sum+nmf_sum) > 0.7 else -1 if rmf > 0 and pmf_sum/(pmf_sum+nmf_sum) < 0.3 else 0
        # VWAP trend: price vs volume-weighted average price
        vwap_num = vwap_den = 0.0
        for j in range(max(0,i-19),i+1):
            jtp = (bars[j][2]+bars[j][3]+bars[j][4])/3
            jvol = float(bars[j][1]) if len(bars[j]) > 1 and bars[j][1] else 0.0
            vwap_num += jtp * jvol
            vwap_den += jvol
        vwap = vwap_num/vwap_den if vwap_den > 0 else price
        vwap_trend = 1 if price > vwap * 1.005 else -1 if price < vwap * 0.995 else 0
        # Online logistic classifier. The target session starts one full day
        # after the feature cutoff, so labels cannot be consumed until i+2.
        features = [1.0, *(math.tanh(x*25) for x in vector), math.tanh(z/2),
                    (2*price-bars[i][2]-bars[i][3])/max(bars[i][2]-bars[i][3],1e-12)]
        def probability(x):
            logit = sum(a*b for a,b in zip(weights,x))
            return 1/(1+math.exp(-max(-30,min(30,logit))))
        if i in training:
            old = training.pop(i)
            error = int(price > bars[i][1])-probability(old)
            weights = [.998*w+.06*error*x for w,x in zip(weights,old)]
        training[i+2] = features
        prob = probability(features)
        online = 1 if prob >= .58 else -1 if prob <= .42 else 0
        path = sum(abs(closes[j]-closes[j-1]) for j in range(i-19,i+1))
        efficiency = abs(price-closes[i-20])/path if path else 0
        regime = trend if efficiency >= .35 else revert if efficiency <= .2 else 0
        if examples:
            neighbors = sorted((math.dist(vector, x), j) for j,x in examples[-501:-1])[:31]
            vote = sum(direction(bars[j+2][4]-bars[j+2][1])/(d+0.001) for d,j in neighbors)
            knn = direction(vote)
            # Rolling out-of-sample voting, using only settled past calls.
            panel = (trend,knn,regime,online,revert,breakout,vol_conf,squeeze,mfi,vwap_trend)
            edge = [0.0]*len(panel)
            for j,previous in records[-121:-1]:
                outcome = direction(bars[j+2][4]-bars[j+2][1])
                for k,side in enumerate(previous):
                    edge[k] += side*outcome
            records.append((i,panel))
            weight = sum(max(0,e)*abs(v) for e,v in zip(edge,panel))
            consensus = sum(max(0,e)*v for e,v in zip(edge,panel))
            adaptive = direction(consensus) if weight>=12 and abs(consensus)>=.65*weight else 0
            # Trend confirmation requires a majority across distinct horizons.
            votes = [direction(price-closes[i-k]) for k in (3,10,20)]
            confirmed = trend if trend==knn and sum(votes)*trend>=1 and abs(z)<2 else 0
            yield i, {"adaptive":adaptive,"confirmed":confirmed,"up":1, "ema":trend, "reversal":revert, "breakout":breakout,
                      "online":online, "regime":regime,
                      "knn":knn, "agreement":trend if trend == knn and not revert else 0,
                      "vol":vol_conf, "squeeze":squeeze, "mfi":mfi, "vwap":vwap_trend}
        examples.append((i,vector))


def score(trades, total):
    n = len(trades)
    wins = sum(r > 0 for r in trades)
    interval = _wilson_interval(wins,n)
    equity = peak = 1.0
    drawdown = 0.0
    for r in trades:
        equity *= max(0, 1+r-COST)
        peak = max(peak,equity)
        drawdown = max(drawdown,1-equity/peak)
    return dict(n=n, hits=wins, accuracy=round(100*wins/n,2) if n else None,
                coverage=round(100*n/total,2), interval=interval,
                net_bps=round(10000*(fmean(trades)-COST),2) if n else None,
                drawdown=round(drawdown*100,2) if n else None,
                above_target=bool(n >= 100 and interval and interval[0] > 85))


def evaluate(pair, bars):
    start = len(bars)*7//10
    trades = {}
    latest = {}
    for i, calls in signals(bars):
        if i+1 == len(bars):
            latest = calls
            break
        if i+2 < start or i+2 >= len(bars):
            continue
        _,o,_,_,c = bars[i+2]
        for name,side in calls.items():
            outcomes = trades.setdefault(name,[])
            if side:
                outcomes.append(side*(c/o-1))
    def date(i):
        return datetime.fromtimestamp(bars[i][0],timezone.utc).date().isoformat()
    return dict(pair=pair, source="Gate spot", candles=len(bars), test_days=len(bars)-start,
                lead_days=2, signal_day=datetime.fromtimestamp(bars[-1][0]+2*DAY,timezone.utc).date().isoformat(),
                first=date(0), start=date(start), end=date(-1), cost_bps=30,
                sha256=hashlib.sha256(json.dumps(bars).encode()).hexdigest(),
                results={key:dict(score(values,len(bars)-start),signal=latest[key]) for key,values in trades.items()})


def benchmark(coin):
    if not isinstance(coin,str) or coin not in PAIRS:
        return {"error":"Unsupported market"}
    pair = PAIRS[coin]
    try:
        bars = _load(pair,int(time.time()//300))
        report = evaluate(pair,bars)
        try:
            report["forward"] = record(report,bars,time.time())
        except (OSError,sqlite3.Error):
            report["forward"] = None
        return report
    except (OSError,ValueError,TypeError,IndexError,KeyError,OverflowError):
        return {"error":"Gate history unavailable or invalid"}
