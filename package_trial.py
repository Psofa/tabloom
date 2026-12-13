import hashlib, json, os, re, subprocess, zipfile
from pathlib import Path

root = Path(__file__).resolve().parent
os.chdir(root)
from build import eid, extension_files
assert re.fullmatch('[a-p]{32}',eid)
dist = root/'dist'
dev = dist/'chrome-local'
version = json.loads((dev/'manifest.json').read_text())['version']
name = f'Tabloom-{version}-Trial'
files = {}
for target in ['darwin-arm64','darwin-amd64','linux-amd64','windows-amd64']:
    system, arch = target.split('-')
    filename = 'tabloom-'+target+('.exe' if system=='windows' else '')
    subprocess.run(['go','build','-buildvcs=false','-trimpath','-ldflags=-s -w','-o',str(dist/filename),'.'],
                   cwd='companion',check=True,env=dict(os.environ,CGO_ENABLED='0',GOOS=system,GOARCH=arch))
    files['bin/'+filename] = (dist/filename).read_bytes()
for f in extension_files:
    files['extension/'+f]=(dev/f).read_bytes()
for f in ['START-HERE.txt','tabloom.sh','tabloom.cmd','demo.json']:
    data=(root/'trial'/f).read_text().replace('@ID@',eid).replace('@VERSION@',version)
    if f.endswith('.cmd'):
        data=data.replace('\n','\r\n')
    files[f]=data.encode()
docs=Path('README.md').read_text()
files['RULES.md']=('# Tabloom\n\nUse the executable for your OS in bin/ for the commands below. See START-HERE.txt for setup.\n\n'+docs[docs.index('## Example'):docs.index('## Distribution')]).encode()
files['PRIVACY.md']=Path('PRIVACY.md').read_bytes()
go=Path(subprocess.check_output(['go','env','GOROOT'],text=True).strip())
files['Go-LICENSE.txt']=next(p.read_bytes() for p in (go/'LICENSE',go.parent/'LICENSE') if p.exists())
def digest(data):
    return hashlib.sha256(data).hexdigest()
files['SHA256SUMS.txt']=''.join(f'{digest(data)}  {f}\n' for f,data in sorted(files.items())).encode()
for f,data in files.items():
    if re.search(rb'BEGIN [A-Z ]*PRIVATE KEY|/Users/[^/]+/|/home/[^/]+/|github_pat_|gh[pousr]_[a-zA-Z0-9]{36}',data):
        raise ValueError(f)
out=dist/(name+'.zip')
with zipfile.ZipFile(out,'w') as z:
    for f,data in sorted(files.items()):
        info=zipfile.ZipInfo(name+'/'+f)
        info.create_system=3
        info.external_attr=(0o100755 if f.startswith('bin/') or f=='tabloom.sh' else 0o100644)<<16
        z.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
out.with_suffix('.zip.sha256').write_text(f'{digest(out.read_bytes())}  {out.name}\n')
print(out, len(files),out.stat().st_size)
