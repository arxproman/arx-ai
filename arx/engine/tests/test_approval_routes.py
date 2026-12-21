import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from arx.web.app import app

class Routes(unittest.TestCase):
    def setUp(self):
        self.calls=[]
        self.registry=SimpleNamespace(get_tool=lambda name:SimpleNamespace(safe=False),execute=lambda name,args:self.calls.append((name,args)) or 'ok')
        self.client=TestClient(app,base_url='http://127.0.0.1:17771')
    def test_prepare_confirm_and_replay(self):
        # Direct privilege route must prepare, never execute based on approved alone.
        with patch('arx.web.app._get_registry',return_value=self.registry):
            r=self.client.post('/api/priv/run',json={'approved':True,'command':'echo fixture'})
            self.assertEqual(r.json()['type'],'confirm');ticket=r.json()['id']
            self.assertEqual(self.calls,[])
            r=self.client.post('/api/confirm',json={'id':ticket,'yes':True,'args':{'command':'changed'}})
            self.assertEqual(r.status_code,200)
            self.assertEqual(self.calls,[('priv_run',{'command':'echo fixture'})])
            self.assertEqual(self.client.post('/api/confirm',json={'id':ticket,'yes':True}).status_code,409)
    def test_foreign_port_and_non_json(self):
        self.assertEqual(self.client.post('/api/priv/run',json={'approved':True},headers={'Origin':'http://localhost:9000'}).status_code,403)
        self.assertEqual(self.client.post('/api/priv/run',content='{}',headers={'Content-Type':'text/plain'}).status_code,415)
if __name__=='__main__':unittest.main()
