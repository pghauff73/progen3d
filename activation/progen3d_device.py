"""Pair ProGen3D desktop with the browser and verify signed local editor licences."""
import base64, hashlib, json, secrets, sys, time, webbrowser
from getpass import getpass
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

SERVICE='ProGen3D.Desktop.v1'
ORIGIN='https://progen3d.com'
ROOT=serialization.load_pem_public_key(Path(__file__).with_name('native-verifier.pem').read_bytes())
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def public(key):
    return key.public_key().public_bytes(serialization.Encoding.X962,serialization.PublicFormat.UncompressedPoint).hex()

def challenge(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()

def proof(key,approval,verifier):
    account,device,code=(approval[k] for k in ('account','device','code'))
    message='.'.join([account,device,code,challenge(verifier)]).encode()
    r,s=utils.decode_dss_signature(key.sign(message,ec.ECDSA(hashes.SHA256())))
    return dict(account=account,device=device,code=code,verifier=verifier,proof=f'{r:064x}{s:064x}')

def validate(lease,key,previous,now,root=ROOT):
    data=lease['signed'].encode()
    sig=bytes.fromhex(lease['signature'])
    if len(sig)!=64:
        raise ValueError('Signature length')
    root.verify(utils.encode_dss_signature(int.from_bytes(sig[:32],'big'),int.from_bytes(sig[32:],'big')),data,ec.ECDSA(hashes.SHA256()))
    doc=json.loads(data)
    if (doc['version']!=1 or doc['issuer']!='progen3d.com' or doc['scope']!='local-editor'
        or doc['product']!='desktop' or doc['publicKey']!=public(key)
        or now+120<previous or now+120<doc['issued'] or doc['expires']<=now
        or not 0<doc['expires']-doc['issued']<=2592000):
        raise ValueError('Inactive or mismatched entitlement')
    return doc

def online(doc,key):
    now=int(time.time())
    nonce=secrets.token_hex(16)
    message='.'.join(['status',doc['account'],doc['device'],str(now),nonce]).encode()
    r,s=utils.decode_dss_signature(key.sign(message,ec.ECDSA(hashes.SHA256())))
    data=dict(account=doc['account'],device=doc['device'],time=now,nonce=nonce,proof=f'{r:064x}{s:064x}')
    req=Request(ORIGIN+'/api/security/devices/status',data=json.dumps(data).encode(),headers={'Content-Type':'application/json'})
    try:
        with build_opener(NoRedirect()).open(req,timeout=10) as response:
            status=json.loads(response.read(2048))
        return status['active'] is True and status['nonce']==nonce and status['expires']>now
    except HTTPError as e:
        if e.code in (401,403):
            return False
        raise
    except (URLError,TimeoutError):
        return None

def run(action):
    from keyring.backends.SecretService import Keyring
    ring=Keyring()
    get=lambda field:ring.get_password(SERVICE,field)
    save=lambda field,value:ring.set_password(SERVICE,field,value)
    raw=get('key')
    if raw:
        key=ec.derive_private_key(int(raw,16),ec.SECP256R1())
    elif action=='pair':
        key=ec.generate_private_key(ec.SECP256R1())
        save('key',format(key.private_numbers().private_value,'064x'))
    else:
        raise ValueError('No key')
    if action=='pair':
        verifier=secrets.token_urlsafe(48)
        request={'product':'desktop','challenge':challenge(verifier),'publicKey':public(key)}
        print('Sign in at '+ORIGIN+'/security and paste this request in Native apps.')
        print(json.dumps(request,separators=(',',':')))
        print('Confirm fingerprint '+public(key)[-16:])
        webbrowser.open(ORIGIN+'/security')
        app=json.loads(getpass('Paste the five-minute approval here (hidden): '))
        req=Request(ORIGIN+'/api/security/devices/exchange',data=json.dumps(proof(key,app,verifier)).encode(),headers={'Content-Type':'application/json'})
        with build_opener(NoRedirect()).open(req,timeout=20) as reply:
            lease=json.loads(reply.read(8192))
        doc=validate(lease,key,0,int(time.time()))
        if doc['device']!=app['device'] or doc['account']!=app['account']:
            raise ValueError('Wrong device')
        save('lease',json.dumps(lease))
    elif action=='check':
        doc=validate(json.loads(get('lease')),key,int(get('last') or 0),int(time.time()))
        if online(doc,key) is False:
            save('lease','')
            raise ValueError('Revoked')
    else:
        raise ValueError('Use pair or check')
    save('last',str(int(time.time())))
    if action=="check":
        print(int(doc["expires"]))
        return
    print(json.dumps({'mode':'local-editor','expires':doc['expires'],'device':doc['device']}))

if __name__=='__main__':
    try:
        run(sys.argv[1])
    except Exception as exc:
        print(json.dumps({'mode':'read-export','reason':type(exc).__name__}))
        sys.exit(1)
