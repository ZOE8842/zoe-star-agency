from zoe_start_de import reserve,finish,current
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
import unittest,os
now=1797710400000
j=dict(market='DE',sec_uid='id1',room_id='42',handle='demo',key='["live-start","DE","id1","42"]',observedAt=now-30000,since=now-60000)
def reply(**kw):return dict(ok=True,live_start_de=dict(state='ok',jobs=[{**j,**kw}]))
verified={('id1','demo','42')}
a=dict(**j,status='Verfügbar',kind='Premium',at=now+500,verified=True)
class Test(unittest.TestCase):
 def setUp(self):
    t=TemporaryDirectory();self.addCleanup(t.cleanup)
    self.db=os.path.join(t.name,'jobs.sqlite')
 def claim(self):return reserve(self.db,reply(),now,1,True,verified)
 def result(self,**changes):return finish(self.db,j,{**a,**changes},reply(),now+1000,True,verified)
 def test_race_and_restart(self):
    with ThreadPoolExecutor(5) as pool:self.assertEqual(sum(len(x) for x in pool.map(lambda _:self.claim(),range(8))),1)
    self.assertFalse(self.claim())
 def test_positive_once(self):
    self.claim();self.assertEqual(self.result()['result'],'eligible');self.assertIsNone(self.result())
 def test_missing_claim(self):
    self.claim();self.assertIsNone(self.result(sec_uid='bad'))
    self.assertIsNone(self.result(verified=False));self.assertIsNone(self.result(status=0))
    self.assertIsNone(self.result(status='Unzulässig'))
    self.assertEqual(self.result(status='Unzulässig',kind=None)['result'],'not_eligible')
 def test_stop_change_and_end(self):
    for response,allowed,ids in [(reply(handle='other'),True,verified),(reply(),False,verified),({},True,verified),(reply(),True,set()),(reply(room_id='5'),True,verified)]:
        self.assertFalse(current(j,response,now,allowed,ids))
 def test_closed(self):
    for r,b,p,v in [(reply(),0,True,verified),(reply(),1,False,verified),(reply(),1,True,set()),(reply(market='FR'),1,True,verified),(reply(observedAt=now-360000),1,True,verified)]:
        self.assertFalse(reserve(self.db,r,now,b,p,v))
 def test_expired(self):
    self.claim();self.assertIsNone(self.result(at=now-400000));self.assertIsNone(self.result(at=now+5000))
 def test_later_session_start(self):
    # Neuerer Stand meldet spaeteren Start: Antwort davor verbraucht den Claim nicht
    self.claim();early={**a,'at':now+100}
    later=reply(since=now+200,observedAt=now+300)
    self.assertIsNone(finish(self.db,j,early,later,now+1000,True,verified))
    self.assertEqual(finish(self.db,j,early,reply(),now+1000,True,verified)['result'],'eligible')
