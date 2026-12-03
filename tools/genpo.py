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
    "Method": ("方法", "方法", "方式", "방법"),
    "Default": ("默认", "預設", "デフォルト", "기본"),
    "DNS (acme.sh)": ("DNS（acme.sh）", "DNS（acme.sh）", "DNS（acme.sh）", "DNS(acme.sh)"),
    "Certificate Authority": ("证书颁发机构", "憑證簽發機構", "認証局", "인증 기관"),
    "Wildcard Base Domain": ("通配基础域", "通配基礎域", "ワイルドカード基本ドメイン", "와일드카드 기본 도메인"),
    "Cloudflare API Token": ("Cloudflare API Token", "Cloudflare API Token", "Cloudflare API Token", "Cloudflare API Token"),
    "DNS Provider": ("DNS 服务商", "DNS 服務商", "DNS プロバイダ", "DNS 제공자"),
    "Aliyun": ("阿里云", "阿里雲", "Alibaba Cloud", "Alibaba Cloud"),
    "Tencent Cloud": ("腾讯云", "騰訊雲", "Tencent Cloud", "Tencent Cloud"),
    "AWS Route 53": ("AWS Route 53", "AWS Route 53", "AWS Route 53", "AWS Route 53"),
    "GoDaddy": ("GoDaddy", "GoDaddy", "GoDaddy", "GoDaddy"),
    "AccessKey ID": ("AccessKey ID", "AccessKey ID", "AccessKey ID", "AccessKey ID"),
    "AccessKey Secret": ("AccessKey Secret", "AccessKey Secret", "AccessKey Secret", "AccessKey Secret"),
    "SecretId": ("SecretId", "SecretId", "SecretId", "SecretId"),
    "SecretKey": ("SecretKey", "SecretKey", "SecretKey", "SecretKey"),
    "Access Key ID": ("Access Key ID", "Access Key ID", "Access Key ID", "Access Key ID"),
    "Access Key Secret": ("Access Key Secret", "Access Key Secret", "Access Key Secret", "Access Key Secret"),
    "API Key": ("API Key", "API Key", "API Key", "API Key"),
    "API Secret": ("API Secret", "API Secret", "API Secret", "API Secret"),
    "Account Email": ("账户邮箱", "帳戶電子郵件", "アカウントメールアドレス", "계정 이메일"),
    "Issue Certificate": ("申请证书", "申請憑證", "証明書を取得", "인증서 발급"),
    "Issuing certificate…": ("正在申请证书……", "正在申請憑證……", "証明書を取得中…", "인증서 발급 중…"),
    "Certificate issued successfully.": ("证书申请成功。", "憑證申請成功。", "証明書を取得しました。", "인증서가 발급되었습니다."),
    "Certificate issuance failed: %s": ("证书申请失败：%s", "憑證申請失敗：%s", "証明書の取得に失敗しました: %s", "인증서 발급 실패: %s"),
    "A wildcard certificate will be requested for the base domain via Cloudflare DNS. Frequent failures may hit CA rate limits.": (
        "将通过 Cloudflare DNS 为基础域申请通配证书；频繁失败可能触发签发机构频率限制。",
        "將透過 Cloudflare DNS 為基礎域申請通配憑證；頻繁失敗可能觸發簽發機構頻率限制。",
        "Cloudflare DNS 経由で基本ドメインのワイルドカード証明書を取得します。失敗が繰り返されると CA のレート制限に達する可能性があります。",
        "Cloudflare DNS를 통해 기본 도메인의 와일드카드 인증서를 발급합니다. 잦은 실패는 CA 요청 한도에 도달할 수 있습니다."),
    "DNS-01 challenge via Cloudflare. This may take one to two minutes, please wait…": (
        "通过 Cloudflare 进行 DNS-01 验证，可能需要一两分钟，请稍候……",
        "透過 Cloudflare 進行 DNS-01 驗證，可能需要一兩分鐘，請稍候……",
        "Cloudflare 経由の DNS-01 チャレンジです。1〜2 分かかる場合があります。お待ちください…",
        "Cloudflare를 통한 DNS-01 챌린지입니다. 1~2분 정도 걸릴 수 있습니다. 잠시 기다려 주세요…"),
    "No public ports needed. Only DNS provider API permission is required.": (
        "无需公网端口，仅需 DNS 服务商 API 权限。",
        "無需公網連接埠，僅需 DNS 服務商 API 權限。",
        "公開ポートは不要で、DNS プロバイダの API 権限のみ必要です。",
        "공개 포트는 필요 없으며 DNS 제공자 API 권한만 있으면 됩니다."),
    "acme.sh Management": ("acme.sh 管理", "acme.sh 管理", "acme.sh 管理", "acme.sh 관리"),
    "Not installed": ("未安装", "未安裝", "未インストール", "미설치"),
    "Latest": ("最新", "最新", "最新", "최신"),
    "Check for Updates": ("检查更新", "檢查更新", "更新を確認", "업데이트 확인"),
    "Install / Update (Official)": ("安装 / 更新（官方）", "安裝 / 更新（官方）", "インストール / 更新（公式）", "설치 / 업데이트(공식)"),
    "Upload acme.sh": ("上传 acme.sh", "上傳 acme.sh", "acme.sh をアップロード", "acme.sh 업로드"),
    "Dependencies": ("依赖", "依賴", "依存関係", "의존성"),
    "Certificates": ("证书", "憑證", "証明書", "인증서"),
    "Renew Now": ("立即续期", "立即續期", "今すぐ更新", "지금 갱신"),
    "Expires": ("到期时间", "到期時間", "有効期限", "만료일"),
    "Are you sure you want to install or update acme.sh?": (
        "确认安装或更新 acme.sh？", "確認安裝或更新 acme.sh？",
        "acme.sh をインストールまたは更新しますか？", "acme.sh를 설치 또는 업데이트하시겠습니까?"),
    "Installing…": ("安装中……", "安裝中……", "インストール中…", "설치 중…"),
    "Installed successfully.": ("安装成功。", "安裝成功。", "インストールが完了しました。", "설치 완료."),
    "Operation failed: %s": ("操作失败：%s", "操作失敗：%s", "操作に失敗しました: %s", "작업 실패: %s"),
    "The uploaded acme.sh (release tarball or single script) will be installed to /etc/caddy/acme.": (
        "上传的 acme.sh（发行包或单脚本）将安装到 /etc/caddy/acme。",
        "上傳的 acme.sh（發行包或單腳本）將安裝到 /etc/caddy/acme。",
        "アップロードした acme.sh（リリース tarball または単一スクリプト）は /etc/caddy/acme にインストールされます。",
        "업로드한 acme.sh(릴리스 tarball 또는 단일 스크립트)는 /etc/caddy/acme에 설치됩니다."),
    "Request certificate renewal now? The CA rate limit may apply if renewed frequently.": (
        "现在请求续期证书吗？频繁续期可能触发签发机构频率限制。",
        "現在請求續期憑證嗎？頻繁續期可能觸發簽發機構頻率限制。",
        "今すぐ証明書を更新しますか？更新が頻繁な場合、CA のレート制限に達する可能性があります。",
        "지금 인증서를 갱신하시겠습니까? 잦은 갱신은 CA 요청 한도에 도달할 수 있습니다."),
    "Renewal completed.": ("续期完成。", "續期完成。", "更新が完了しました。", "갱신 완료."),
    "Download proxy (optional)": ("下载代理（可选）", "下載代理（可選）", "ダウンロードプロキシ（任意）", "다운로드 프록시(선택)"),
    "Configuration saved. Certificate issuance in progress; it will be applied automatically once completed.": (
        "配置已保存。证书申请中，完成后自动生效。",
        "設定已儲存。憑證申請中，完成後自動生效。",
        "設定を保存しました。証明書を取得中です。完了後に自動的に適用されます。",
        "구성이 저장되었습니다. 인증서 발급이 진행 중이며 완료되면 자동 적용됩니다."),
    "Certificate task": ("证书任务", "憑證任務", "証明書タスク", "인증서 작업"),
    "acme.sh Log": ("acme.sh 日志", "acme.sh 日誌", "acme.sh ログ", "acme.sh 로그"),
    "Pending…": ("处理中……", "處理中……", "処理中…", "처리 중…"),
    "Failed: %s": ("失败：%s", "失敗：%s", "失敗: %s", "실패: %s"),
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
