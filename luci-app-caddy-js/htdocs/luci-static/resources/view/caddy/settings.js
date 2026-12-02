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

const callGeneratedConfig = rpc.declare({
	object: 'luci.caddy',
	method: 'get_generated_config',
	expect: { '': {} }
});

/* 表单布局：内容居中 + 标签列定宽右对齐 + 输入框列对齐（覆盖 argon 写死的 17rem 宽度） */
const FORM_CSS = `
.cbi-map {
	max-width: 1080px;
	margin: 0 auto;
}
div.cbi-value {
	display: flex !important;
	align-items: center;
	margin: 8px 0;
}
div.cbi-value-title {
	flex: 0 0 180px;
	width: 180px !important;
	min-width: 180px !important;
	padding-right: 16px !important;
	text-align: right !important;
	box-sizing: border-box;
}
div.cbi-value-field {
	flex: 1 1 auto;
	min-width: 0;
}
div.cbi-value-field input[type="text"],
div.cbi-value-field input[type="password"],
div.cbi-value-field select {
	width: 100% !important;
	min-width: 0 !important;
	max-width: 420px !important;
	box-sizing: border-box;
}
div.cbi-value-field .control-group {
	display: flex !important;
	flex-wrap: nowrap !important;
	align-items: center;
	max-width: 420px;
}
div.cbi-value-field .control-group input {
	flex: 1 1 auto !important;
	width: auto !important;
	min-width: 0 !important;
	max-width: none !important;
}
div.cbi-value-field .control-group .cbi-button {
	flex: 0 0 auto !important;
	width: auto !important;
	margin: 0 0 0 2px !important;
}
div.cbi-value-field input[type="checkbox"] {
	width: 16px !important;
}
`;


const UI_BUILD = 'UI build 2026-12-02.3';

return view.extend({
	map: null,

	load() {
		return Promise.all([
			uci.load('caddy'),
			L.resolveDefault(callGeneratedConfig(), { config: '' })
		]);
	},

	updateGenerated(text) {
		const el = document.getElementById('caddy_generated_config');
		if (el)
			el.textContent = text || '';
	},

	/* 事务性保存（AGENTS.md §5）：
	 * 写 UCI（不生效）→ 服务端生成 + caddy validate →
	 * 通过才提交并 reload；失败回滚 UCI，旧配置与服务原样不动。 */
	handleSaveApply(ev, mode) {
		return this.map.save().then(() => {
			return L.resolveDefault(callSaveConfig(), { success: false, error: 'RPC call failed' });
		}).then(res => {
			if (res && res.success) {
				ui.addNotification(null, E('p', _('Configuration saved, validated and applied.')), 'info');
				return L.resolveDefault(callGeneratedConfig(), { config: '' }).then(r => {
					this.updateGenerated(r.config);
				});
			}

			ui.addNotification(null, E('div', [
				E('p', {}, _('Configuration validation failed. Nothing was applied and the running service is untouched.')),
				E('pre', { 'style': 'white-space:pre-wrap;max-height:20em;overflow:auto' }, (res && res.error) ? res.error : '')
			]), 'error');

			/* 服务端已回滚 UCI，客户端同步重载为上一次生效值，避免残留未保存状态 */
			uci.unload('caddy');
			return uci.load('caddy').then(() => this.map.render());
		}).catch(err => {
			ui.addNotification(null, E('p', _('Failed to save configuration: ') + (err && err.message ? err.message : err)), 'error');
		});
	},

	render(data) {
		let m, s, o;
		const generated = (data[1] && data[1].config) || '';

		m = new form.Map('caddy', _('Caddy Settings'));

		this.map = m;

		s = m.section(form.TypedSection, 'caddy');
		s.anonymous = true;

		o = s.option(form.Flag, 'enabled', _('Enabled'));
		o.rmempty = false;
		o.default = o.disabled;

		o = s.option(form.Value, 'listen_port', _('Listen Port'));
		o.datatype = 'port';
		o.default = '80';
		o.rmempty = false;

		o = s.option(form.Flag, 'auto_https', _('Automatic HTTPS'));
		o.default = o.enabled;
		o.rmempty = false;

		o = s.option(form.Flag, 'auto_cert', _('Automatic Certificate'));
		o.default = o.enabled;
		o.rmempty = false;

		o = s.option(form.Value, 'tls_cert', _('Certificate File Path'));
		o.depends('auto_cert', '0');
		o.rmempty = false;

		o = s.option(form.Value, 'tls_key', _('Private Key File Path'));
		o.depends('auto_cert', '0');
		o.rmempty = false;

		o = s.option(form.Value, 'data_dir', _('Default Root Directory'),
			_('Fallback root directory for static sites without their own root path.'));
		o.datatype = 'string';
		o.default = '/mnt';

		o = s.option(form.Flag, 'log', _('Enable Log'));
		o.default = o.enabled;
		o.rmempty = false;

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = () => {
			return E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Generated Caddyfile')),
				E('pre', {
					'id': 'caddy_generated_config',
					'style': 'white-space:pre-wrap;word-break:break-all;background:rgba(0,0,0,0.04);padding:0.75em;border-radius:4px'
				}, generated)
			]);
		};

		return m.render().then(node => E('div', {}, [
			E('style', {}, FORM_CSS),
			node,
			E('p', { 'style': 'text-align:right;color:#aaa;font-size:11px' }, UI_BUILD)
		]));
	},

	handleSave: null
});
