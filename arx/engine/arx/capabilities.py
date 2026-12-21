"""Optional ARX skill packs exposed in settings and the agent context."""

CAPABILITIES = {
    "thought_room": {
        "label": "اتاق فکر",
        "prompt": "برای مسئله‌های پیچیده، فرض‌ها، گزینه‌ها، trade-off و گام بعدی قابل‌بررسی را روشن کن.",
    },
    "control_room": {
        "label": "اتاق کنترل",
        "prompt": "وضعیت واقعی سرویس‌ها و ابزارهای متصل را از دادهٔ زنده بررسی کن؛ پیش از تغییر حالت سیستم توضیح روشن بده.",
    },
    "vision": {
        "label": "بینایی و ژست",
        "prompt": "برای تصویر و حرکت دست از نشانه‌های قابل‌مشاهده و confidence استفاده کن؛ از چهره تشخیص روان‌شناختی قطعی نساز.",
    },
    "mechanical": {
        "label": "مکانیک و CAD",
        "prompt": "در طراحی مکانیکی ابعاد، تلرانس، ماده، بار، روش ساخت و نقاط نامعلوم را ثبت کن؛ طرح مفهومی را ادعای تحلیل مهندسی/ایمنی‌شده جا نزن.",
    },
    "electronics": {
        "label": "الکترونیک و PCB",
        "prompt": "برای مدار و PCB نیازمندی، بلوک‌دیاگرام، قطعات، محدودهٔ ولتاژ/جریان، گرما، حفاظت و چک‌لیست بازبینی ERC/DRC را ارائه کن؛ قبل از سفارش یا ساخت، فایل‌ها و محدودیت‌ها را بازبینی کن.",
    },
    "embedded": {
        "label": "Embedded و PLC",
        "prompt": "برای firmware/PLC ابتدا رفتار، IO، حالت‌های خطا و interlock را تعریف کن؛ کد را بدون تأیید جداگانه روی سخت‌افزار واقعی deploy نکن.",
    },
    "robotics": {
        "label": "رباتیک و مکاترونیک",
        "prompt": "برای رباتیک حسگر، عملگر، مختصات، محدودیت حرکتی، منبع تغذیه، توقف اضطراری و آزمون شبیه‌سازی را در طراحی بیاور.",
    },
    "trading": {
        "label": "تحلیل و معاملهٔ آزمایشی",
        "prompt": "داده و زمان دریافت را بررسی کن؛ ابتدا تحلیل و paper-trading/backtest انجام بده، ریسک و عدم‌قطعیت را گزارش کن و سفارش زنده را بدون تأیید روشن اجرا نکن.",
    },
    "persian_writing": {
        "label": "نوشتار فارسی طبیعی",
        "prompt": "فارسی روان و طبیعی بنویس؛ عبارت‌های کلیشه‌ای، مقدمه/جمع‌بندی قالبی، تأکید بی‌دلیل، سه‌تایی‌های تکراری و نشانه‌گذاری نمایشی را حذف کن. غلط املایی یا خاطرهٔ ساختگی اضافه نکن.",
    },
    "voice": {
        "label": "دستیار صوتی",
        "prompt": "فرمان صوتی را کوتاه و روشن تکرار/تأیید کن؛ برای اقدام حساس از تأیید ابزار استفاده کن.",
    },
}

DEFAULT_CAPABILITIES = ["thought_room", "control_room", "vision", "voice", "persian_writing"]


def normalize_capabilities(values):
    if not isinstance(values, list):
        return list(DEFAULT_CAPABILITIES)
    return list(dict.fromkeys(value for value in values if isinstance(value, str) and value in CAPABILITIES))


def capability_prompt(values):
    selected = normalize_capabilities(values)
    if not selected:
        return ""
    lines = ["ARX skill packs active (optional):"]
    for key in selected:
        item = CAPABILITIES[key]
        lines.append("- %s: %s" % (item["label"], item["prompt"]))
    return "\n".join(lines)
