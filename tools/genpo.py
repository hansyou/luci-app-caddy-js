#!/usr/bin/env python3
# luci-app-caddy-js i18n 同步工具
#
# 用法: python3 tools/genpo.py
#   1) 扫描 view/*.js 与 menu.d 收集 msgid
#   2) 从现有 po 文件继承翻译（翻译以 po 文件为准，永久保存）
#   3) NEW_STRINGS 提供新增词条的翻译（四语言）
#   4) 重写 pot + zh_Hans/zh_Hant/ja/ko（自动丢弃废弃词条）
import re, os, sys, json, collections

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BASE = os.path.abspath(BASE)
PKG = os.path.join(BASE, 'luci-app-caddy-js')
VIEW = os.path.join(PKG, 'htdocs/luci-static/resources/view/caddy')
MENU = os.path.join(PKG, 'root/usr/share/luci/menu.d/luci-app-caddy-js.json')

# 新增词条翻译：msgid -> (zh_Hans, zh_Hant, ja, ko)
NEW_STRINGS = {
    "Log Path": ("日志路径", "日誌路徑", "ログのパス", "로그 경로"),
    "Pause Refresh": ("暂停刷新", "暫停刷新", "更新を一時停止", "새로고침 일시정지"),
    "Resume Refresh": ("继续刷新", "繼續刷新", "更新を再開", "새로고침 재개"),
    "View the original file in the terminal if you need the full content.": (
        "如需完整内容，请到终端查看原文件。", "如需完整內容，請在終端機查看原始檔案。",
        "完全な内容が必要な場合は、ターミナルで元のファイルを確認してください。",
        "전체 내용이 필요한 경우 터미널에서 원본 파일을 확인하세요."),
    "All": ("全部", "全部", "すべて", "전체"),
    "Errors only (4xx/5xx)": ("仅错误（4xx/5xx）", "僅錯誤（4xx/5xx）", "エラーのみ（4xx/5xx）", "오류만 (4xx/5xx)"),
    "Success only (2xx)": ("仅成功（2xx）", "僅成功（2xx）", "成功のみ（2xx）", "성공만 (2xx)"),
    "Search (host / IP / path)": ("搜索（域名 / IP / 路径）", "搜尋（網域 / IP / 路徑）", "検索（ホスト / IP / パス）", "검색 (호스트 / IP / 경로)"),
    "Requires the domain to resolve to this device and ports 80/443 to be reachable.": (
        "需本机域名解析且 80/443 可被访问",
        "需本機網域解析且 80/443 可被存取",
        "ドメインが本機を解決し、ポート 80/443 から到達可能である必要があります",
        "도메인이 이 장치로 해석되고 80/443 포트가 접근 가능해야 합니다"),
    "Port": ("端口", "連接埠", "ポート", "포트"),
    "Time": ("时间", "時間", "時刻", "시간"),
    "Status": ("状态", "狀態", "ステータス", "상태"),
    "Method": ("方法", "方法", "メソッド", "메서드"),
    "Host": ("域名", "網域名稱", "ホスト", "호스트"),
    "Path": ("路径", "路徑", "パス", "경로"),
    "Source": ("来源", "來源", "送信元", "출처"),
    "Duration": ("耗时", "耗時", "応答時間", "소요 시간"),
    "Requests": ("请求日志", "請求日誌", "リクエストログ", "요청 로그"),
    "Runtime Log": ("运行日志", "執行日誌", "実行ログ", "실행 로그"),
    "Total %d requests (%d errors), showing the latest %d.": (
        "共 %d 条请求（错误 %d 条），显示最近 %d 条。",
        "共 %d 條請求（錯誤 %d 條），顯示最近 %d 條。",
        "リクエスト %d 件（エラー %d 件）、最新 %d 件を表示。",
        "요청 %d건(오류 %d건), 최근 %d건 표시."),
}

LANGS = ['zh_Hans', 'zh_Hant', 'ja', 'ko']


def collect_refs():
    refs = collections.defaultdict(set)
    pat = re.compile(r"_\('((?:[^'\\]|\\.)*)'\)")
    for fn in sorted(os.listdir(VIEW)):
        if not fn.endswith('.js'):
            continue
        rel = 'applications/luci-app-caddy-js/htdocs/luci-static/resources/view/caddy/' + fn
        for line in open(os.path.join(VIEW, fn), encoding='utf-8'):
            for m in pat.finditer(line):
                refs[m.group(1).replace("\\'", "'")].add(rel)
    menu = json.load(open(MENU, encoding='utf-8'))
    rel = 'applications/luci-app-caddy-js/root/usr/share/luci/menu.d/luci-app-caddy-js.json'
    for entry in menu.values():
        t = entry.get('title')
        if t:
            refs[t].add(rel)
    return refs


def parse_po(path):
    """返回 {msgid: msgstr}（仅扁平词条，跳过头部空 msgid）"""
    out = {}
    if not os.path.exists(path):
        return out
    msgid = msgstr = None
    mode = None
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n')
        if line.startswith('msgid '):
            if msgid:
                out[msgid] = msgstr or ''
            msgid = json.loads(line[6:].strip().replace('\\"', '"').replace('\\n', '\n')) if False else _unquote(line[6:])
            msgstr = None
            mode = 'id'
        elif line.startswith('msgstr '):
            msgstr = _unquote(line[7:])
            mode = 'str'
        elif line.startswith('"') and mode == 'str':
            msgstr += _unquote(line)
        elif line.startswith('"') and mode == 'id':
            msgid += _unquote(line)
    if msgid:
        out[msgid] = msgstr or ''
    out.pop('', None)
    return out


def _unquote(s):
    s = s.strip()
    if s.startswith('"'):
        s = s[1:]
    if s.endswith('"'):
        s = s[:-1]
    return s.replace('\\n', '\n').replace('\\"', '"').replace('\\\\', '\\')


def esc(s):
    return s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')


def main():
    refs = collect_refs()

    # 继承现有翻译
    catalog = {}
    existing = {l: parse_po(os.path.join(PKG, 'po', l, 'caddy.po')) for l in LANGS}
    for msgid in refs:
        vals = tuple(existing[l].get(msgid, '') for l in LANGS)
        if any(vals):
            catalog[msgid] = vals

    # 新词条
    catalog.update({k: v for k, v in NEW_STRINGS.items() if k in refs})

    missing = sorted(m for m in refs if m not in catalog)
    if missing:
        sys.exit('缺少翻译（请加入 NEW_STRINGS）: %r' % missing)

    dropped = sum(1 for l in LANGS for m in existing[l] if m not in refs)

    def entries(idx):
        out = []
        for msgid in sorted(refs, key=lambda s: (s.lower(), s)):
            for r in sorted(refs[msgid]):
                out.append('#: %s' % r)
            out.append('msgid "%s"' % esc(msgid))
            out.append('msgstr "%s"' % esc('' if idx is None else catalog[msgid][idx]))
            out.append('')
        return '\n'.join(out)

    open(os.path.join(PKG, 'po/templates/caddy.pot'), 'w', encoding='utf-8').write(
        'msgid ""\nmsgstr "Content-Type: text/plain; charset=UTF-8\\n"\n\n' + entries(None))

    date = '2026-12-03 00:00+0800'
    team = {'zh_Hans': 'Chinese', 'zh_Hant': 'Chinese', 'ja': 'Japanese', 'ko': 'Korean'}
    for i, lang in enumerate(LANGS):
        hdr = (
            'msgid ""\nmsgstr ""\n'
            '"Project-Id-Version: PACKAGE VERSION\\n"\n'
            '"Report-Msgid-Bugs-To: \\n"\n'
            '"POT-Creation-Date: %s\\n"\n'
            '"PO-Revision-Date: %s\\n"\n'
            '"Last-Translator: MomoFlora <2519840456@qq.com>\\n"\n'
            '"Language-Team: %s\\n"\n'
            '"Language: %s\\n"\n'
            '"MIME-Version: 1.0\\n"\n'
            '"Content-Type: text/plain; charset=UTF-8\\n"\n'
            '"Content-Transfer-Encoding: 8bit\\n"\n\n' % (date, date, team[lang], lang))
        open(os.path.join(PKG, 'po', lang, 'caddy.po'), 'w', encoding='utf-8').write(hdr + entries(i))

    print('OK: %d msgids（废弃 %d 条已清理）' % (len(refs), dropped))


if __name__ == '__main__':
    main()
