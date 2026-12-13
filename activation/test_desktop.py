import unittest,json
from progen3d_device import proof,challenge,public,validate,ec,hashes,utils
from cryptography.exceptions import InvalidSignature
class TestDesktop(unittest.TestCase):
    def test_lease(self):
        signer=ec.generate_private_key(ec.SECP256R1())
        key=ec.generate_private_key(ec.SECP256R1())
        def issue(**overrides):
            row=dict(version=1,issuer='progen3d.com',scope='local-editor',product='desktop',publicKey=public(key),issued=100,expires=1000)
            row.update(overrides)
            text=json.dumps(row)
            r,s=utils.decode_dss_signature(signer.sign(text.encode(),ec.ECDSA(hashes.SHA256())))
            return dict(signed=text,signature=f'{r:064x}{s:064x}')
        def check(lease,previous=0,now=200):
            return validate(lease,key,previous,now,signer.public_key())
        self.assertEqual(check(issue())['product'],'desktop')
        for args in [(issue(),0,1000),(issue(),800,200),(issue(product='android'),),(issue(expires=2592101),),(issue(publicKey='bad'),)]:
            self.assertRaises(ValueError,check,*args)
        lease=issue()
        lease['signed']+=' '
        self.assertRaises(InvalidSignature,check,lease)
        response=proof(key,dict(account='a',device='b',code='c'),'x'*65)
        sig=response['proof']
        key.public_key().verify(utils.encode_dss_signature(int(sig[:64],16),int(sig[64:],16)),('a.b.c.'+challenge('x'*65)).encode(),ec.ECDSA(hashes.SHA256()))
unittest.main()
