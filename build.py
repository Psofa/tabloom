import base64,hashlib,json,shutil
from pathlib import Path
root=Path(__file__).resolve().parent
ext=root/'extension'
dist=root/'dist'
dist.mkdir(exist_ok=True)
dev=dist/'chrome-local'
dev.mkdir(exist_ok=True)
key=(root/'dev.pub').read_text().strip()
eid=''.join(chr(97+int(n,16)) for n in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
extension_files=['manifest.json','16.png','32.png','48.png','128.png','panel.js','panel.css','panel.html','worker.js','routes.mjs','templates.mjs']
for name in extension_files:
    shutil.copyfile(ext/name,dev/name)
m=json.loads((ext/'manifest.json').read_text())
(dev/'manifest.json').write_text(json.dumps(dict(m,key=key),ensure_ascii=False,indent=2))
if __name__=='__main__':
    print(eid)
