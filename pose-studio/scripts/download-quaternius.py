"""Fetch free Standard editions using itch.io's public download flow. No account/payment."""
import urllib.request, urllib.parse, re, json, http.cookiejar, pathlib, concurrent.futures, zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]/'assets/source'
def download(entry):
 key,slug=entry;out=ROOT/(key+'.zip')
 if out.exists() and zipfile.is_zipfile(out):return key+' already downloaded'
 op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
 url='https://quaternius.itch.io/'+slug
 def get(u):return op.open(u,timeout=90).read().decode()
 def token(html):return re.search(r'name="csrf_token" value="([^"]+)',html).group(1)
 def post(u,csrf,referer):return json.loads(op.open(urllib.request.Request(u,urllib.parse.urlencode({'csrf_token':csrf}).encode(),headers={'Referer':referer,'X-Requested-With':'XMLHttpRequest'}),timeout=90).read())
 html=get(url);page=post(url+'/download_url',token(html),url)['url'];html=get(page)
 uploads=re.findall(r'<a[^>]*data-upload_id="(\d+)"[^>]*>',html)
 if len(uploads)!=1:raise RuntimeError(key+': expected exactly one free archive; inspect the page')
 result=post(url+'/file/'+uploads[0]+'?source=game_download',token(html),page)
 if result.get('errors') or not result.get('url'):raise RuntimeError(key+': download unavailable')
 print(key+': downloading free archive',flush=True)
 with op.open(result['url'],timeout=90) as response,out.with_suffix('.partial').open('wb') as target:
  while chunk:=response.read(1024*1024):target.write(chunk)
 partial=out.with_suffix('.partial')
 if not zipfile.is_zipfile(partial):raise RuntimeError(key+': invalid ZIP')
 partial.replace(out);return key+': saved '+str(out.stat().st_size//1048576)+' MB'
if __name__=='__main__':
 ROOT.mkdir(parents=True,exist_ok=True)
 entries=[('monsters','bestiary-dungeon-monsters-kit'),('animations','universal-animation-library'),('animations-2','universal-animation-library-2')]
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
  for result in pool.map(download,entries):print(result,flush=True)
