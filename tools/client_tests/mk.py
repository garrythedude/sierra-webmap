from PIL import Image, PngImagePlugin
def dmi(path,states,w=32,h=32):
    cells=[c for s in states for c in s[2]]; im=Image.new('RGBA',(w*len(cells),h))
    for i,c in enumerate(cells):
        t=Image.new('RGBA',(w,h),(0,0,0,0)); x0,y0,x1,y1=c[1] if len(c)>1 and isinstance(c[1],tuple) else (8,8,24,24)
        t.paste(c[0],(x0,y0,x1,y1)); im.paste(t,(i*w,0))
    d='# BEGIN DMI\nversion = 4.0\n\twidth = %d\n\theight = %d\n'%(w,h)+''.join('state = "%s"\n\tdirs = %d\n\tframes = 1\n'%(s[0],s[1]) for s in states)+'# END DMI\n'
    p=PngImagePlugin.PngInfo(); p.add_text('Description',d,zip=True); im.save(path,'PNG',pnginfo=p)
import shutil
S,N,E,W=(255,0,0,255),(0,255,0,255),(0,0,255,255),(255,255,0,255)
SE,SW,NE,NW=(255,0,255,255),(0,255,255,255),(255,128,0,255),(128,128,128,255)
four=[(c,) for c in(S,N,E,W)]; eight=[(c,) for c in(S,N,E,W,SE,SW,NE,NW)]
dmi('a.png',[('four',4,four),('eight',8,eight),('blank',1,[((0,0,0,0),)]),('white',1,[((255,255,255,255),)]),('grey',1,[((200,200,200,255),)]),('bar',1,[((255,255,255,255),(14,2,18,14))]),('turf',1,[((40,40,40,255),(1,1,31,31))])])
dmi('b.png',[('',1,[((255,0,255,255),)]),('white',1,[((0,255,255,255),)])])
dmi('c.png',[('white',1,[((0,255,0,255),)])])
for n in 'abc': shutil.move(n+'.png',n+'.dmi')
