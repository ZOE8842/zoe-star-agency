import zoe_test as z
import json,time,io,contextlib
from unittest.mock import patch
def fake(prompt,shape,think,ctx,deadline):
    a={'id':'Z0','op':'total'} if shape else 'test'
    return {'response':json.dumps(a),'done_reason':'stop'}
with patch.object(z,'ask',fake):
    stream=io.StringIO()
    with contextlib.redirect_stdout(stream):z.live()
    rows=[json.loads(line) for line in stream.getvalue().splitlines()]
    z.check(len(rows)==120)
    z.check(sum(r.get('ok',False) for r in rows)==4)
    z.check(sum(r['mode']=='fr' for r in rows)==3)
    print('MOCK only. 120 calls simulated, 4 expected passes, 113 expected rejected, 3 manual.')
for reason,value,expected in [('stop',900,True),('length',900,False),('stop',901,False),('stop',900.0,False)]:
    sample=[('A','A','gift',900)]
    with patch.object(z,'dataset',return_value=sample),patch.object(z,'ask',return_value={'response':json.dumps(dict(id='Z1',total=value,gifts=1,visits=0)),'done_reason':reason}):
        z.check(z.trial(('direct',1,1,8192,1),time.monotonic()+10)['ok']==expected)
print('Mock checks: exact, truncated, wrong and float cases passed')
