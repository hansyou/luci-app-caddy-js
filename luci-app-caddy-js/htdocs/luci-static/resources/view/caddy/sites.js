'use strict';
'require form';
'require rpc';
'require uci';
'require ui';
'require view';

const callSaveConfig = rpc.declare({
	object: 'luci.caddy',
	method: 'save_config',
	timeout: 60000,
	expect: { '': {} }
});

/* 全尺寸通用：输入框撑满、密码框 input+按钮强制同行 */
const TABLE_CSS = `
.cbi-tblsection { width: 100%; }
.cbi-tblsection td.cbi-value-field > div { width: 100%; box-sizing: border-box; }
.cbi-tblsection input.cbi-input-text,
.cbi-tblsection input.cbi-input-password,
.cbi-tblsection select {
	width: 100% !important;
	min-width: 0 !important;
	max-width: none !important;
	box-sizing: border-box;
	margin: 0 !important;
}
.cbi-tblsection input[type="checkbox"] {
	width: 16px !important;
	margin: 0 3px !important;
}
.cbi-tblsection td.cbi-value-field .control-group {
	display: flex !important;
	flex-wrap: nowrap !important;
	align-items: center;
	width: 100%;
}
.cbi-tblsection td.cbi-value-field .control-group input {
	flex: 1 1 auto !important;
	width: auto !important;
	min-width: 0 !important;
	max-width: none !important;
}
.cbi-tblsection td.cbi-value-field .control-group .cbi-button {
	flex: 0 0 auto !important;
	width: auto !important;
	margin: 0 0 0 2px !important;
	white-space: nowrap;
}
@media screen and (min-width: 1281px) {
	.cbi-tblsection table.cbi-section-table {
		display: table !important;
		width: 100% !important;
		table-layout: fixed !important;
		border-collapse: collapse;
	}
	.cbi-tblsection table.cbi-section-table thead { display: table-header-group !important; }
	.cbi-tblsection table.cbi-section-table tbody { display: table-row-group !important; }
	.cbi-tblsection table.cbi-section-table tfoot { display: table-footer-group !important; }
	.cbi-tblsection tr.cbi-section-table-row,
	.cbi-tblsection tr.cbi-section-table-titles,
	.cbi-tblsection tr.cbi-section-table-filter {
		display: table-row !important;
		flex-wrap: nowrap !important;
	}
	.cbi-tblsection .th, .cbi-tblsection .td,
	.cbi-tblsection th.cbi-section-table-cell, .cbi-tblsection td.cbi-value-field,
	.cbi-tblsection td.cbi-section-table-cell {
		display: table-cell !important;
		flex: none !important;
		padding: 7px 4px !important;
		text-align: left !important;
		vertical-align: middle !important;
		box-sizing: border-box;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cbi-tblsection th.cbi-section-table-cell { white-space: normal; }
	.cbi-tblsection .td[data-title]::before,
	.cbi-tblsection .tr[data-title]::before { display: none !important; content: none !important; }
	.cbi-tblsection .td[data-name="enabled"],
	.cbi-tblsection .td[data-name="tls"],
	.cbi-tblsection .td[data-name="auth"],
	.cbi-tblsection .td[data-name="browse"] {
		padding-left: 2px !important;
		padding-right: 2px !important;
		text-align: center !important;
	}
	.cbi-tblsection input[type="checkbox"] {
		margin: 0 auto !important;
		display: block;
	}
	.cbi-tblsection th.cbi-section-actions,
	.cbi-tblsection td.cbi-section-actions {
		width: 110px;
		white-space: nowrap;
		text-align: center !important;
	}
}
@media screen and (max-width: 1280px) {
	/* 手机/平板：交还主题的响应式堆叠布局（每格带标签、可换行），
	   仅清除桌面遗留的固定列宽 */
	.cbi-tblsection .th, .cbi-tblsection .td,
	.cbi-tblsection th.cbi-section-table-cell, .cbi-tblsection td.cbi-value-field,
	.cbi-tblsection td.cbi-section-table-cell {
		width: auto !important;
	}
	.cbi-tblsection th.cbi-section-actions,
	.cbi-tblsection td.cbi-section-actions {
		width: auto !important;
	}
}
`;


const UI_BUILD = 'UI build 2026-12-04.2';

return view.extend({
	map: null,

	load() {
		return uci.load('caddy');
	},

	/* 事务性保存（AGENTS.md §5）：写 UCI → 服务端生成 + 校验 → 通过才生效 */
	handleSaveApply(ev, mode) {
		return this.map.save().then(() => {
			return L.resolveDefault(callSaveConfig(), { success: false, error: 'RPC call failed' });
		}).then(res => {
			if (res && res.success) {
				if (res.pending) {
					ui.addNotification(null, E('p', _('Configuration saved. Certificate issuance in progress; it will be applied automatically once completed.')), 'info');
				} else {
					ui.addNotification(null, E('p', _('Configuration saved, validated and applied.')), 'info');
				}
				return;
			}

			ui.addNotification(null, E('div', [
				E('p', {}, _('Configuration validation failed. Nothing was applied and the running service is untouched.')),
				E('pre', { 'style': 'white-space:pre-wrap;max-height:20em;overflow:auto' }, (res && res.error) ? res.error : '')
			]), 'error');

			/* 服务端已回滚 UCI，客户端同步重载为上一次生效值 */
			uci.unload('caddy');
			return uci.load('caddy').then(() => this.map.render());
		}).catch(err => {
			ui.addNotification(null, E('p', _('Failed to save configuration: ') + (err && err.message ? err.message : err)), 'error');
		});
	},

	/* 通用列：HTTPS / 认证 / 用户名 / 密码 */
	addCommonOptions(s) {
		let o;

		o = s.option(form.Flag, 'tls', _('Enable HTTPS'));
		o.default = o.enabled;
		o.rmempty = false;
		o.width = '52px';

		o = s.option(form.Flag, 'auth', _('Enable Auth'));
		o.default = o.disabled;
		o.rmempty = false;
		o.width = '52px';

		o = s.option(form.Value, 'username', _('Username'));
		o.width = '8%';

		o = s.option(form.Value, 'password', _('Password'));
		o.password = true;
		o.width = '16%';
	},

	/* 按类型新建条目并立即暂存 */
	addEntry(section, type) {
		const sid = this.map.data.add('caddy', 'proxy_site');
		this.map.data.set('caddy', sid, 'type', type);
		return this.map.save(null, true);
	},

	render(data) {
		let m, s, o;

		m = new form.Map('caddy', _('Site Entries'));
		this.map = m;

		/* ---------- 反向代理 ---------- */
		s = m.section(form.TableSection, 'proxy_site', _('Reverse Proxy'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.filter = L.bind(function(section) {
			return uci.get('caddy', section, 'type') === 'reverse_proxy';
		}, this);
		s.handleAdd = L.bind(function() {
			return this.addEntry(s, 'reverse_proxy');
		}, this);

		o = s.option(form.Flag, 'enabled', _('Enabled'));
		o.default = o.enabled;
		o.rmempty = false;
		o.width = '36px';

		o = s.option(form.Value, 'domain', _('Domain'));
		o.width = '16%';

		o = s.option(form.Value, 'port', _('Port'));
		o.datatype = 'port';
		o.placeholder = '8080 / 8443';
		o.width = '64px';

		o = s.option(form.Value, 'upstream', _('Upstream'));
		o.rmempty = false;
		o.width = '22%';

		this.addCommonOptions(s);

		/* ---------- 静态网站 ---------- */
		s = m.section(form.TableSection, 'proxy_site', _('Static Site'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.filter = L.bind(function(section) {
			return uci.get('caddy', section, 'type') === 'static';
		}, this);
		s.handleAdd = L.bind(function() {
			return this.addEntry(s, 'static');
		}, this);

		o = s.option(form.Flag, 'enabled', _('Enabled'));
		o.default = o.enabled;
		o.rmempty = false;
		o.width = '36px';

		o = s.option(form.Value, 'domain', _('Domain'));
		o.width = '15%';

		o = s.option(form.Value, 'port', _('Port'));
		o.datatype = 'port';
		o.placeholder = '8080 / 8443';
		o.width = '64px';

		o = s.option(form.Value, 'static_root', _('Document Root'));
		o.width = '20%';

		o = s.option(form.Flag, 'browse', _('Directory Browsing'));
		o.default = o.disabled;
		o.rmempty = false;
		o.width = '36px';

		this.addCommonOptions(s);

		return m.render().then(node => E('div', {}, [
			E('style', {}, TABLE_CSS),
			node,
			E('p', { 'style': 'text-align:right;color:#aaa;font-size:11px' }, UI_BUILD)
		]));
	},

	handleSave: null
});
