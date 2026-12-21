"""Expiring, single-use approvals bound to a deep copy of tool arguments."""
import copy
import secrets
import threading
import time

class Approvals:
    def __init__(self, ttl=120, limit=128, clock=time.monotonic):
        self.ttl, self.limit, self.clock = ttl, limit, clock
        self.entries = {}
        self.lock = threading.Lock()

    def prepare(self, name, args):
        with self.lock:
            now = self.clock()
            self.entries = {k:v for k,v in self.entries.items() if v[0] > now}
            if len(self.entries) >= self.limit:
                raise ValueError('Too many pending approvals')
            ticket = 'desk_' + secrets.token_urlsafe(24)
            self.entries[ticket] = (now+self.ttl, name, copy.deepcopy(args))
        return {'type':'confirm','id':ticket,'tool':name,'args':copy.deepcopy(args),
                'question':'Confirm this exact tool and arguments within 120 seconds.'}

    def consume(self, ticket, yes):
        with self.lock:
            entry = self.entries.pop(ticket, None)
        if entry is None or entry[0] <= self.clock():
            raise ValueError('Approval missing, expired or already used')
        if yes is not True:
            return None
        return entry[1], entry[2]
