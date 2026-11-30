# 生成《学习教练》部署问题与方案说明（DOCX）
# 用法：python tools/make-deploy-doc.py <输出路径.docx>

import sys
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ACCENT = RGBColor(0x2F, 0x6F, 0x5E)
GREY = RGBColor(0x66, 0x66, 0x66)


def set_base_font(doc):
    style = doc.styles['Normal']
    style.font.name = '微软雅黑'
    style.font.size = Pt(10.5)
    rpr = style.element.get_or_add_rPr()
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts')
        rpr.append(rfonts)
    rfonts.set(qn('w:eastAsia'), '微软雅黑')
    rfonts.set(qn('w:ascii'), '微软雅黑')
    rfonts.set(qn('w:hAnsi'), '微软雅黑')


def shade(cell, hexcolor):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:fill'), hexcolor)
    tc_pr.append(shd)


def add_table(doc, headers, rows, widths=None):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = 'Table Grid'
    table.autofit = False

    hdr = table.rows[0].cells
    for i, text in enumerate(headers):
        hdr[i].text = ''
        p = hdr[i].paragraphs[0]
        run = p.add_run(text)
        run.bold = True
        run.font.size = Pt(9.5)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        shade(hdr[i], '2F6F5E')

    for row in rows:
        cells = table.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = ''
            p = cells[i].paragraphs[0]
            run = p.add_run(str(text))
            run.font.size = Pt(9)

    if widths:
        for row in table.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Cm(w)

    return table


def h1(doc, text):
    p = doc.add_heading(text, level=1)
    for run in p.runs:
        run.font.color.rgb = ACCENT
        run.font.name = '微软雅黑'
    return p


def h2(doc, text):
    p = doc.add_heading(text, level=2)
    for run in p.runs:
        run.font.color.rgb = RGBColor(0x33, 0x33, 0x33)
        run.font.name = '微软雅黑'
    return p


def para(doc, text, bold=False, size=10.5, color=None, space_after=6):
    p = doc.add_paragraph()
    run = p.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    if color:
        run.font.color.rgb = color
    p.paragraph_format.space_after = Pt(space_after)
    return p


def bullet(doc, text):
    p = doc.add_paragraph(text, style='List Bullet')
    for run in p.runs:
        run.font.size = Pt(10)
    return p


def numbered(doc, text):
    p = doc.add_paragraph(text, style='List Number')
    for run in p.runs:
        run.font.size = Pt(10)
    return p


def build(out_path):
    doc = Document()
    set_base_font(doc)

    title = doc.add_heading('《学习教练》部署问题与方案说明', level=0)
    for run in title.runs:
        run.font.name = '微软雅黑'
        run.font.color.rgb = ACCENT

    sub = doc.add_paragraph()
    run = sub.add_run('记录 2026 年 11 月部署过程中遇到的全部问题、诊断依据与可选方案')
    run.font.size = Pt(10)
    run.font.color.rgb = GREY

    # 一
    h1(doc, '一、结论先行')
    para(doc, '项目本身已经完整可用：能生成计划、能打卡、能出周报、能一键调整、能装到手机。'
              '部署受阻的唯一原因不是代码，而是「零成本 + 国内可访问 + HTTPS」这三个条件很难同时满足。')
    para(doc, '两句话结论：')
    bullet(doc, '答辩演示：用本地 + Cloudflare 隧道，零成本，当场可用。')
    bullet(doc, '长期在线：需要一台云服务器（约 15 元/月），一次配置好，之后就是正常网站。')

    # 二
    h1(doc, '二、部署到底在解决什么')
    para(doc, '一个网站能被别人打开，只需要三样东西：')
    numbered(doc, '一台一直开着的机器（运行程序）')
    numbered(doc, '一个公网能访问到的地址')
    numbered(doc, '一个让浏览器信任的访问方式（HTTPS，装到手机时必需）')
    para(doc, '难点只有一个：目前这台「机器」是你的个人电脑。个人电脑会关机、会睡眠，'
              '所以地址会失效；而国内网络对境外免费托管的拦截，让「把程序放到别人机器上」这条路也变窄了。')

    # 三
    h1(doc, '三、遇到的问题逐个说明')
    rows = [
        ['1', 'Vercel 显示部署成功，但网页打不开',
         '*.vercel.app 的域名被 DNS 污染（解析到 Facebook 的 IP 段），拿到真实 IP 后直连也在 0.2 秒内被重置',
         '配置层面无法解决',
         'Vercel 在国内不可用，放弃'],
        ['2', 'Vercel 构建失败：pnpm install 退出码 1',
         '目录里同时存在 package-lock.json 和 pnpm-lock.yaml，Vercel 优先选了过期的 pnpm 锁文件',
         '删除 pnpm-lock.yaml，只保留一份锁文件',
         '一个项目只保留一种包管理器'],
        ['3', '部署后首页 500',
         '托管平台的文件系统只读，SQLite 文件写不进去',
         '退到 /tmp 临时库（不持久），或接 Turso 云数据库',
         '线上需要真正的云数据库'],
        ['4', 'Netlify 站点建好了，但部署返回 403',
         '账号层面限制（免费计划 / 站点数量 / 验证状态）；直接调 API 也返回 403 且响应体为空',
         '需要登录后台查看提示',
         '暂不可用，不再投入'],
        ['5', '能不能把整个网站放 GitHub Pages',
         'GitHub Pages 只能托管静态文件，本项目需要服务端渲染、API 接口和数据库',
         '不能',
         '可用于放"作品集"静态页'],
        ['6', '手机装好的图标，过一会儿点开是 404',
         '免费隧道每次重启地址都变，桌面图标指向的是旧地址',
         '换固定域名，或每次重新添加',
         '只有固定域名能彻底解决'],
        ['7', '隧道跑几小时后地址失效',
         '免费服务本身不稳定，后台进程也会被系统回收',
         '改用 cloudflared，并用自己的窗口保持运行',
         '演示前现开即可'],
        ['8', '下载 cloudflared 卡住或失败',
         'GitHub release 的下载域名被干扰，实测只有几十 KB/s',
         '改用 gh-proxy.com 镜像下载，67 秒完成',
         '镜像可用'],
        ['9', 'npm install 报权限错误 / 文件占用',
         'npm 默认把缓存写在 AppData，当前环境不允许写入',
         '指定 --cache 到项目目录内',
         '一次性配置'],
        ['10', 'pnpm 装完后 Next 报找不到 @swc/helpers / @next/env',
         'pnpm 的隔离式 node_modules 与 Next 的打包方式冲突',
         '改用 npm 安装',
         '本项目统一用 npm，不用 pnpm'],
        ['11', '手机上无法"添加到主屏幕"',
         '浏览器只在 HTTPS 或 localhost 下允许安装 PWA',
         '隧道提供 HTTPS',
         '没有 HTTPS 就只能加普通快捷方式'],
        ['12', '域名指向国内服务器后打不开',
         '境内服务器绑定域名必须先完成 ICP 备案',
         '备案，或改为境外接入',
         '备案免费，但要等 2–3 周'],
    ]
    add_table(doc, ['#', '现象', '原因', '怎么处理', '结论'], rows, widths=[0.9, 4.0, 5.6, 3.4, 2.1])

    # 四
    h1(doc, '四、可选方案对比')
    plans = [
        ['本地运行', '仅本机', '—', 'localhost', '否', '0 元', '别人看不到'],
        ['Cloudflare 隧道', '可以', '否（每次都变）', '有', '否（需电脑开机）', '0 元', '依赖个人电脑'],
        ['Vercel + Turso', '不可以', '是', '有', '是', '0 元', '国内网络阻断'],
        ['Netlify', '可以', '是', '有', '是', '0 元', '账号 403，暂不可用'],
        ['GitHub Pages', '可以', '是', '有', '是', '0 元', '只能放静态页'],
        ['国内云服务器', '可以', '是（用 IP）', '无', '是', '约 15 元/月', '没有 HTTPS'],
        ['国内服务器 + 域名 + 备案', '可以', '是', '有', '是', '15 元/月 + 域名', '备案需 2–3 周'],
    ]
    add_table(doc, ['方案', '国内能打开', '地址固定', 'HTTPS', '24 小时在线', '成本', '主要限制'], plans,
              widths=[3.2, 1.8, 2.2, 1.4, 2.2, 2.4, 2.8])

    # 五
    h1(doc, '五、推荐路线')

    h2(doc, '5.1 现在到答辩：本地 + Cloudflare 隧道')
    para(doc, '成本 0 元，已经验证可用。缺点是需要电脑开机、地址每次变化。')
    para(doc, '操作：在项目目录运行 npm run dev，再双击 tunnel.cmd，窗口里出现的 https 地址就是手机可以打开的地址。')

    h2(doc, '5.2 想要"随时能打开"：国内云服务器')
    para(doc, '约 15 元/月。买一台 2 核 2G 的轻量应用服务器，把项目放上去，用 http://服务器IP:3000 访问。'
              '代码不需要改动，SQLite 可以直接用，因为服务器有真实磁盘。')
    para(doc, '这条路不需要域名、不需要备案，是性价比最高的"真正上线"。')

    h2(doc, '5.3 想要"正式域名 + HTTPS"')
    para(doc, '两种做法：')
    bullet(doc, '域名解析到 Cloudflare，用命名隧道回源到自己的电脑：不涉及境内接入，通常不需要备案，HTTPS 立刻可用；缺点仍是电脑要开机。')
    bullet(doc, '域名解析到国内服务器：必须完成 ICP 备案，之后可以正常使用 80/443 端口和免费 SSL 证书。')

    # 六
    h1(doc, '六、答辩当天操作清单')
    numbered(doc, '提前一天：把电脑的睡眠和息屏全部设为「从不」。')
    numbered(doc, '提前 30 分钟：打开一个窗口运行 npm run dev，确认 http://localhost:3000 正常。')
    numbered(doc, '再开一个窗口（或双击 tunnel.cmd）运行隧道，记下打印出来的 https 地址。')
    numbered(doc, '用自己的手机打开该地址，重新「添加到主屏幕」，确认能从桌面全屏打开。')
    numbered(doc, '现场演示：生成计划 → 打卡 → 看周报 → 一键应用到剩余计划。')
    numbered(doc, '全程录屏一份，作为网络故障时的兜底。')

    para(doc, '如果现场网络异常：直接改用本地 http://localhost:3000 演示，功能完全一样，'
              '只是手机无法安装——提前说明"安装演示请看录屏"即可。', bold=False)

    # 七
    h1(doc, '七、名词解释')
    glossary = [
        ['域名', '别人访问你网站时输入的地址，例如 study.example.com。需要按年付费。'],
        ['服务器', '一台一直开着、有公网地址的电脑。网站程序跑在上面。'],
        ['备案（ICP）', '在中国大陆境内提供网站服务，域名需要在工信部登记。免费，但要等 2–3 周。'],
        ['HTTPS', '加密的访问方式，浏览器地址栏显示锁图标。证书本身免费。'],
        ['隧道', '在公网和你的电脑之间建立一条通道，让别人能访问到你电脑上的服务。'],
        ['PWA', '让网页可以"安装"到手机桌面、全屏运行的技术。本身免费，但要求 HTTPS。'],
    ]
    add_table(doc, ['名词', '含义'], glossary, widths=[3.0, 13.0])

    # 八
    h1(doc, '八、相关文件位置')
    files = [
        ['study-coach-app/', '项目主目录'],
        ['study-coach-app/tunnel.cmd', '双击启动 Cloudflare 隧道'],
        ['study-coach-app/tools/cloudflared.exe', '隧道客户端'],
        ['study-coach-app/tools/named-tunnel.md', '固定域名的详细步骤'],
        ['study-coach-app/.env.local', '密钥与数据库配置（不要提交到 Git）'],
        ['study-coach-app/data/study.db', '本地数据库'],
    ]
    add_table(doc, ['文件', '说明'], files, widths=[6.0, 10.0])

    doc.save(out_path)
    print('saved', out_path)


if __name__ == '__main__':
    build(sys.argv[1])
