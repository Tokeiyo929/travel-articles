# -*- coding: utf-8 -*-
import sys
sys.stdout.reconfigure(encoding='utf-8')
parts = [open(f'D:/GitHub/travel-articles/tmp_p{i}.md', encoding='utf-8').read() for i in (1, 2, 3)]
open('D:/GitHub/travel-articles/trip4.md', 'w', encoding='utf-8').write('\n'.join(parts))
t = open('D:/GitHub/travel-articles/trip4.md', encoding='utf-8').read()
print('chars', len(t))
print('imgs', t.count('](images'))
print('videos', t.count('<video'))
print('posters', t.count('poster='))
for w in ['美哭了', '治愈', '绝绝子', '人间值得', '此生必去', '震撼', '几点']:
    if w in t:
        print('禁词!', w)
import os, re
missing = [m for m in re.findall(r'images/tokyo/(\S+?)\)', t)
           if not os.path.exists('D:/GitHub/travel-articles/' + 'images/tokyo/' + m)]
print('missing media:', missing or 'none')
