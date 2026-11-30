# 生成给老师看的《部署情况说明》
# 用法：python tools/make-teacher-doc.py <输出路径.docx>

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
    for attr in ('w:eastAsia', 'w:ascii', 'w:hAnsi'):
        rfonts.set(qn(attr), '微软雅黑')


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
        run = hdr[i].paragraphs[0].add_run(text)
        run.bold = True
        run.font.size = Pt(9.5)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        shade(hdr[i], '2F6F5E')

    for row in rows:
        cells = table.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = ''
            run = cells[i].paragraphs[0].add_run(str(text))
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


def para(doc, text, bold=False, size=10.5, color=None):
    p = doc.add_paragraph()
    run = p.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    if color:
        run.font.color.rgb = color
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

    title = doc.add_heading('《学习教练》部署情况说明', level=0)
    for run in title.runs:
        run.font.name = '微软雅黑'
        run.font.color.rgb = ACCENT

    sub = doc.add_paragraph()
    run = sub.add_run('学生：张海燕　　课程：《数智编程技术基础及应用》　　日期：2026 年 11 月 16 日')
    run.font.size = Pt(9.5)
    run.font.color.rgb = GREY

    # 一
    h1(doc, '一、我最初的目标')
    para(doc, '我想做的不是一个“能跑起来的演示”，而是一个真正能用的东西。')
    para(doc, '起因很具体：每次准备考试都会列计划，但计划写完就死了——'
              '网上搜来的模板不认识我的作息，直接问 AI 得到的三十天计划看起来完美，'
              '可我第一天就做不完，后面全废。')
    para(doc, '所以我给自己定的目标是：')
    numbered(doc, '把一句“我要 30 天复习考研数学”变成一份每天能执行、且不会超时的计划；')
    numbered(doc, '执行过程中能记录打卡，并据此判断“是排太满还是没执行”；')
    numbered(doc, '根据判断自动调整后面的计划——这是我理解中现有工具缺失的那一环。')
    para(doc, '课程要求标志性成果“已部署上线或以教师认可的方式稳定运行”，'
              '所以我一直在努力让它有一个别人能打开的地址。', bold=False)

    # 二
    h1(doc, '二、目前完成到什么程度')
    para(doc, '功能已经完整，本地运行正常，可以与老师现场一起验收：')
    add_table(doc, ['模块', '状态'], [
        ['目标输入与计划生成（AI 出阶段比例，代码算天数与日期）', '完成'],
        ['日历视图：任意一天查看任务，可直接打卡', '完成'],
        ['周报复盘：引用真实数字指出问题并给建议', '完成'],
        ['一键应用建议：把“任务量降到 70%”真正落到剩余每一天', '完成'],
        ['多用户：注册登录、数据隔离（已用两个账号交叉验证）', '完成'],
        ['移动端适配：底部导航（今天 / 计划 / 我的）', '完成'],
        ['PWA：可添加到手机主屏幕', '完成'],
        ['自动化测试：生成引擎 18 项、鉴权隔离 8 项', '完成'],
    ])

    gerund = doc.add_paragraph()
    run = gerund.add_run('三轮以上迭代均有记录：生成链路 → 打卡与周报 → 一键调整 → 多用户。')
    run.font.size = Pt(10)

    # 三
    h1(doc, '三、部署上遇到的问题')
    para(doc, '我把能免费试的平台基本都试了一遍，结果如下（均为实际测试，非推测）：')
    add_table(doc, ['平台 / 方式', '结果', '原因'], [
        ['Vercel', '部署成功但打不开',
         '域名在国内被 DNS 污染，拿到真实 IP 后连接也被重置；境外访问正常'],
        ['Netlify', '站点建成但部署被暂停',
         '团队免费额度已用完，需等 11 月 27 日下一计费周期恢复（页面有明确提示）'],
        ['GitHub Pages', '不适用',
         '只能托管静态文件；本项目有接口、服务端渲染和数据库'],
        ['Cloudflare Pages', '未采用',
         '需要额外的 Next.js 适配，改造成本高'],
        ['Zeabur', '不适用',
         '现为管理自有服务器的控制台，仍需自行准备机器'],
        ['免费隧道（Cloudflare）', '可以用',
         '有 HTTPS、手机可安装，但地址每次启动都会变，且依赖我的电脑开机'],
        ['国内轻量服务器', '可行但需付费',
         '约 15 元/月，地址固定、24 小时在线；用 IP 访问没有 HTTPS，PWA 无法安装'],
    ], widths=[4.2, 4.0, 7.8])

    para(doc, '核心矛盾：要让别人随时打开，必须有一台一直开机的机器；'
              '免费托管平台中，国外服务在国内访问不稳定，国内服务需要付费。', bold=True)

    # 四
    h1(doc, '四、我现在可以做到的几种方式')
    add_table(doc, ['方案', '地址', '是否能随时打开', '成本', '手机可安装'], [
        ['本地运行 + 临时隧道', '每次启动会变', '仅电脑开机时', '0 元', '可以'],
        ['等 Netlify 额度（11 月 27 日）', '固定', '可以', '0 元', '可以'],
        ['国内轻量服务器', '固定 IP', '可以', '约 15 元/月', '不可以（无 HTTPS）'],
        ['服务器 + 域名', '固定域名', '可以', '约 240 元/年', '可以'],
    ], widths=[5.0, 3.2, 2.6, 2.6, 2.6])

    # 五
    h1(doc, '五、想请老师确认的三件事')
    para(doc, '1. 课程最低验收条件写的是“已部署上线或以教师认可的方式稳定运行”。'
              '如果我现场用“本地运行 + 临时公网地址”演示，并把生成、打卡、周报复盘完整走一遍，'
              '这种方式能否被认可？')
    para(doc, '2. 如果必须公网可访问，课程是否接受 http://服务器IP:3000 这种没有域名的形式？'
              '（这样每月约 15 元，今天就能上线，但手机无法“安装成应用”）')
    para(doc, '3. 手机安装 PWA 这个效果，是否属于必须展示的内容？'
              '如果是，我需要购买域名并等待备案（约 2–3 周），想确认是否会影响提交时间。')

    # 六
    h1(doc, '六、我可以现场配合验证的内容')
    bullet(doc, '打开网站，从输入目标到生成完整计划（约 20 秒）；')
    bullet(doc, '在日历上切换日期、打卡、查看进度；')
    bullet(doc, '生成一周复盘，并演示“一键应用”后计划如何变轻；')
    bullet(doc, '用两个账号演示数据互不可见；')
    bullet(doc, '解释任意一段关键实现（计划生成、校验规则、鉴权与数据隔离）。')

    para(doc, '如果需要，我可以随时把电脑带到课堂，或者录一段完整演示视频。',
         color=GREY, size=9.5)

    doc.save(out_path)
    print('saved', out_path)


if __name__ == '__main__':
    build(sys.argv[1])
