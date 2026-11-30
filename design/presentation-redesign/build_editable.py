"""Editable Office import fallback: one native shape per line, avoiding PDF grouping."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape
from PIL import Image
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
ROOT=Path(__file__).resolve().parents[2]
for n,f in [('Arial','Arial.ttf'),('Bold','Arial Bold.ttf')]:pdfmetrics.registerFont(TTFont(n,'/System/Library/Fonts/Supplemental/'+f))
P='http://schemas.openxmlformats.org/presentationml/2006/main';A='http://schemas.openxmlformats.org/drawingml/2006/main';R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';PK='http://schemas.openxmlformats.org/package/2006/relationships'
cream='#F5F1E8';sage='#91A88D';mint='#B9DDB6';peach='#FFBDB0';ink='#333333'
slides=[];media={}; cur=[]; rels=[]; shapeid=1
E=lambda v:str(round(v*12700))
def xfrm(x,y,w,h):return f'<a:xfrm><a:off x="{E(x)}" y="{E(y)}"/><a:ext cx="{E(w)}" cy="{E(h)}"/></a:xfrm>'
def idname(label):
 global shapeid
 shapeid+=1
 return f'<p:cNvPr id="{shapeid}" name="{escape(label)}"/>'
def rect(x,y,w,h,col):
 cur.append('<p:sp><p:nvSpPr>'+idname('Color')+'<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>'+xfrm(x,y,w,h)+f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="{col[1:]}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>')
def text(s,x,y,size=22,bold=False,col=ink):
 # A separate text shape prevents Canva's PDF paragraph-merging heuristic.
 cur.append('<p:sp><p:nvSpPr>'+idname(s)+'<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>'+xfrm(x,y,920-x,size*1.35)+f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="0" marR="0" indent="0"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr><a:r><a:rPr lang="ru-RU" sz="{round(size*100)}" b="{int(bold)}"><a:solidFill><a:srgbClr val="{col[1:]}"/></a:solidFill><a:latin typeface="Arial"/><a:ea typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>{escape(s)}</a:t></a:r><a:endParaRPr lang="ru-RU" sz="{round(size*100)}"/></a:p></p:txBody></p:sp>')
def lines(ss,x,y,size=22,gap=29,bold=False,col=ink):
 for i,s in enumerate(ss):text(s,x,y+i*gap,size,bold,col)
def img(p,x,y,w,h):
 p=ROOT/p; iw,ih=Image.open(p).size;scale=min(w/iw,h/ih);ww=iw*scale;hh=ih*scale;x+=(w-ww)/2;y+=(h-hh)/2
 key=str(p)
 if key not in media:media[key]=f'image{len(media)+1}.png'
 rid=f'rId{len(rels)+2}';rels.append((rid,'image','../media/'+media[key]))
 cur.append('<p:pic><p:nvPicPr>'+idname(p.stem)+'<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="'+rid+'"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>'+xfrm(x,y,ww,hh)+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')
def start(n,bg=cream):
 global cur,rels,shapeid
 cur=[];rels=[];shapeid=1
 rect(0,0,960,540,bg);text('BoviID',40,23,15,True);text(f'{n:02d} / 09',856,23,14)
def title(ss,y=75,size=43):
 for i,s in enumerate(ss):
  w=pdfmetrics.stringWidth(s,'Bold',size)+24;rect(40,y+i*(size+14),w,size+9,ink if i==0 else cream);text(s,52,y+i*(size+14)-1,size,True,cream if i==0 else ink)
def rule(y):rect(40,y,880,1,ink)
def end():slides.append((cur.copy(),rels.copy()))
class Links:
 def linkURL(self,*a,**k):pass
 def save(self):pass
c=Links(); OUT=ROOT/'output/pdf/BoviID-editable.pptx'
source=(ROOT/'design/presentation-redesign/build.py').read_text();exec(source[source.index('# 1'):])
XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
group='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
def relationships(rr):return XML+f'<Relationships xmlns="{PK}">'+''.join(f'<Relationship Id="{rid}" Type="{R}/{typ}" Target="{target}"/>' for rid,typ,target in rr)+'</Relationships>'
with ZipFile(OUT,'w',ZIP_DEFLATED) as z:
 def put(p,s):z.writestr(p,XML+s if not s.startswith('<?xml') else s)
 overrides={'/ppt/presentation.xml':'presentation','/ppt/slideMasters/slideMaster1.xml':'slideMaster','/ppt/slideLayouts/slideLayout1.xml':'slideLayout'}
 for i in range(1,10):overrides[f'/ppt/slides/slide{i}.xml']='slide'
 put('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+''.join(f'<Override PartName="{p}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.{t}+xml"/>' for p,t in overrides.items())+'<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>')
 put('_rels/.rels',relationships([('rId1','officeDocument','ppt/presentation.xml')]))
 put('ppt/presentation.xml',f'<p:presentation xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{R}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+''.join(f'<p:sldId id="{255+i}" r:id="rId{i+1}"/>' for i in range(1,10))+f'</p:sldIdLst><p:sldSz cx="{E(960)}" cy="{E(540)}" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>')
 put('ppt/_rels/presentation.xml.rels',relationships([('rId1','slideMaster','slideMasters/slideMaster1.xml')]+[(f'rId{i+1}','slide',f'slides/slide{i}.xml') for i in range(1,10)]))
 for i,(sh,rr) in enumerate(slides,1):
  put(f'ppt/slides/slide{i}.xml',f'<p:sld xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{R}"><p:cSld><p:spTree>'+group+''.join(sh)+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>')
  put(f'ppt/slides/_rels/slide{i}.xml.rels',relationships([('rId1','slideLayout','../slideLayouts/slideLayout1.xml')]+rr))
 put('ppt/slideLayouts/slideLayout1.xml',f'<p:sldLayout xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{R}" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>'+group+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>')
 put('ppt/slideLayouts/_rels/slideLayout1.xml.rels',relationships([('rId1','slideMaster','../slideMasters/slideMaster1.xml')]))
 put('ppt/slideMasters/slideMaster1.xml',f'<p:sldMaster xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{R}"><p:cSld><p:spTree>'+group+'</p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>')
 put('ppt/slideMasters/_rels/slideMaster1.xml.rels',relationships([('rId1','slideLayout','../slideLayouts/slideLayout1.xml'),('rId2','theme','../theme/theme1.xml')]))
 colors={'dk1':'333333','lt1':'F5F1E8','dk2':'333333','lt2':'F5F1E8','accent1':'91A88D','accent2':'B9DDB6','accent3':'FFBDB0','accent4':'8379AA','accent5':'333333','accent6':'F5F1E8','hlink':'333333','folHlink':'333333'}
 font='<a:latin typeface="Arial"/><a:ea typeface="Arial"/><a:cs typeface="Arial"/>'
 fill='<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
 line='<a:ln w="9525">'+fill+'<a:prstDash val="solid"/></a:ln>'
 put('ppt/theme/theme1.xml',f'<a:theme xmlns:a="{A}" name="BoviID"><a:themeElements><a:clrScheme name="BoviID">'+''.join(f'<a:{n}><a:srgbClr val="{v}"/></a:{n}>' for n,v in colors.items())+'</a:clrScheme><a:fontScheme name="Arial"><a:majorFont>'+font+'</a:majorFont><a:minorFont>'+font+'</a:minorFont></a:fontScheme><a:fmtScheme name="BoviID"><a:fillStyleLst>'+fill*3+'</a:fillStyleLst><a:lnStyleLst>'+line*3+'</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'*3+'</a:effectStyleLst><a:bgFillStyleLst>'+fill*3+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>')
 for path,name in media.items():z.write(path,'ppt/media/'+name)
print(OUT)
