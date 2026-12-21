import unittest
from arx.web.approvals import Approvals

class ApprovalTests(unittest.TestCase):
    def test_snapshot_and_single_use(self):
        a=Approvals();args={'command':['echo','one']}
        t=a.prepare('run',args);args['command'][1]='changed'
        self.assertEqual(a.consume(t['id'],True),('run',{'command':['echo','one']}))
        with self.assertRaises(ValueError): a.consume(t['id'],True)
    def test_deny_and_expiry(self):
        now=[0];a=Approvals(clock=lambda:now[0])
        t=a.prepare('run',{});self.assertIsNone(a.consume(t['id'],False))
        with self.assertRaises(ValueError): a.consume(t['id'],True)
        t=a.prepare('run',{});now[0]=121
        with self.assertRaises(ValueError): a.consume(t['id'],True)
    def test_capacity(self):
        a=Approvals(limit=1);a.prepare('run',{})
        with self.assertRaises(ValueError): a.prepare('run',{})
if __name__=='__main__': unittest.main()
