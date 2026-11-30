from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'output/pdf/BoviID-visual-guide.pdf'
pdfmetrics.registerFont(TTFont('Arial','/System/Library/Fonts/Supplemental/Arial.ttf'))
pdfmetrics.registerFont(TTFont('Bold','/System/Library/Fonts/Supplemental/Arial Bold.ttf'))
c=canvas.Canvas(str(OUT),pagesize=(960,540)); c.setTitle('BoviID — цифровой паспорт КРС'); c.setAuthor('ITshechka')
cream='#F5F1E8';sage='#91A88D';mint='#B9DDB6';peach='#FFBDB0';ink='#333333'
def rect(x,y,w,h,col):
 c.setFillColor(HexColor(col));c.rect(x,540-y-h,w,h,fill=1,stroke=0)
def text(s,x,y,size=22,bold=False,col=ink):
 c.setFillColor(HexColor(col));c.setFont('Bold' if bold else 'Arial',size);c.drawString(x,540-y-size,s)
def lines(ss,x,y,size=22,gap=29,bold=False,col=ink):
 for i,s in enumerate(ss):text(s,x,y+i*gap,size,bold,col)
def img(p,x,y,w,h): c.drawImage(ImageReader(str(ROOT/p)),x,540-y-h,w,h,preserveAspectRatio=True,anchor='c',mask='auto')
def start(n,bg=cream):
 rect(0,0,960,540,bg);text('BoviID',40,23,15,True);text(f'{n:02d} / 09',856,23,14)
def title(ss,y=75,size=43):
 for i,s in enumerate(ss):
  w=pdfmetrics.stringWidth(s,'Bold',size)+24;rect(40,y+i*(size+14),w,size+9,ink if i==0 else cream);text(s,52,y+i*(size+14)-1,size,True,cream if i==0 else ink)
def end():c.showPage()
def rule(y):rect(40,y,880,1,ink)
# 1
start(1,sage);title(['ЦИФРОВОЙ','ПАСПОРТ КРС'],105,48)
img(Path('design/homepage-redesign/assets/hero-cow-lifecycle.png'),520,86,400,350)
lines(['История животного —','от журналов до решений.'],52,268,27,35)
text('Пилот: ТОО «Якорь-СК»',52,402,20)
text('ITshechka · AI Industry Hackathon · кейс № 1',40,487,15)
end()
# 2
start(2,peach);title(['ДАННЫЕ ФЕРМЫ'])
for val,label,y in [('9','журналов',166),('82 620','строк',240),('2 610','животных',314),('4,5 года','истории',388)]:
 text(val,52,y,39,True);text(label,280,y+12,22)
img(Path('design/homepage-redesign/assets/import-to-timeline.png'),520,154,400,310)
text('Журналы связываются в единую историю каждого животного.',40,492,18)
end()
# 3
start(3,cream);title(['МОЛОКО НЕ СДАВАТЬ'])
for num,head,body,y in [('01','Ветврач вносит лечение','Препарат, начало и длительность курса',171),('02','Система считает дату','Курс + срок ожидания по препарату',260),('03','Оператор видит ограничение','Список животных и дата окончания',349)]:
 text(num,44,y,22,True);text(head,95,y,25,True);text(body,95,y+35,18)
img(Path('design/homepage-redesign/assets/milk-withholding-timeline.png'),570,173,350,264)
text('Не заменяет ветеринарные документы. Назначения остаются за ветврачом.',40,490,15)
end()
# 4
start(4,mint);title(['ОДНА ИСТОРИЯ —','ЧЕТЫРЕ РОЛИ'])
roles=[('Зоотехник',['Осеменения, отёлы,','удои и перемещения.']),('Ветврач',['Здоровье, лечение','и ограничения.']),('Оператор',['Рабочие списки','на текущий день.']),('Руководитель',['Поголовье, тревоги','и общая картина.'])]
for i,(head,body) in enumerate(roles):
 x=40+i*225;text(f'0{i+1}',x,263,38,True);text(head,x,324,24,True);lines(body,x,366,19,27)
rule(451);text('Импорт объединяет журналы. Роли определяют задачи и доступ.',40,477,21)
end()
# 5
start(5,cream);title(['ПАСПОРТ ЖИВОТНОГО'])
lines(['Идентификатор и происхождение.','Статусы и полная история событий.','У каждого события — источник.'],52,177,24,42)
text('Журнал → событие → паспорт → выписка',52,333,25,True)
text('QR позволяет проверить подлинность выписки.',52,389,21)
img(Path('docs/img/cover-cow-lifecycle.png'),575,158,350,270)
rule(459);text('Проверяемая история вместо разрозненных записей.',40,482,20)
end()
# 6
start(6,sage);title(['СТАДО НА ОДНОМ ЭКРАНЕ'])
for x,val,label in [(52,'1 156','голов в стаде'),(357,'537','дойных коров'),(662,'244','с неполной историей')]:
 text(val,x,193,64,True);text(label,x,279,23)
rule(345);lines(['Клик по числу открывает список животных.','Группы и тревоги помогают выбрать следующую задачу.'],52,376,25,40)
text('Снимок данных прототипа на 31.10.2026',40,492,15)
end()
# 7
start(7,cream);title(['ПРОГНОЗ ВЫБРАКОВКИ'])
lines(['В группу риска попадает 12 % коров —','и 61 % тех, кто действительно выбыл за 90 дней.'],52,158,25,34)
text('Доля выбывших за следующие 90 дней',52,259,19,True)
text('В среднем по стаду',52,307,20);rect(300,304,95,36,sage);text('4,8 %',410,307,23,True)
text('В группе риска',52,365,20);rect(300,362,470,36,mint);text('23,8 %',785,365,23,True)
text('Риск в группе в 4,9 раза выше среднего.',52,426,23,True)
text('Отложенные данные 2025–2026 гг. Решение остаётся за специалистом.',40,493,15)
end()
# 8
start(8,peach);title(['ИМПОРТ ДАННЫХ ФЕРМЫ'])
text('82 620',52,158,62,True);text('строк обработано',355,185,25)
vals=[('56 760','приняты как есть',sage),('25 527','исправлены правилами',mint),('333','на проверку человеку',cream)]
for i,(v,l,col) in enumerate(vals):
 x=52+i*300;rect(x,286,260,5,ink);text(v,x,312,40,True);text(l,x,368,19)
text('0 потеряно',52,435,28,True);text('9 листов Excel → 2 610 паспортов',355,441,24)
end()
# 9
start(9,mint);title(['BoviID'],100,61)
lines(['Работает без сети — записи','уходят на сервер сами.','Русский и казахский.'],52,214,26,35)
text('ДАЛЬШЕ',52,360,17,True)
lines(['Вторая ферма · офлайн на Android','Интеграция с ИСЖ'],52,394,23,33)
img(Path('docs/img/foodtrack-qr.png'),665,104,220,220)
text('foodtrack.beast-inside.kz',644,348,19)
text('github.com/SOGINASA/BoviID',618,384,19)
c.linkURL('https://foodtrack.beast-inside.kz',(635,170,915,200),relative=0)
c.linkURL('https://github.com/SOGINASA/BoviID',(610,132,920,163),relative=0)
text('Команда ITshechka',40,492,18,True)
end();c.save();print(OUT)
