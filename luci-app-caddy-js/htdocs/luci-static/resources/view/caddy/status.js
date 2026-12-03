'use strict';
'require fs';
'require poll';
'require request';
'require rpc';
'require ui';
'require view';

const callCaddyStatus = rpc.declare({
	object: 'luci.caddy',
	method: 'get_status',
	expect: { '': {} }
});

const callLatestVersion = rpc.declare({
	object: 'luci.caddy',
	method: 'get_latest_version',
	timeout: 30000,
	expect: { '': {} }
});

const callUpgradeBinary = rpc.declare({
	object: 'luci.caddy',
	method: 'upgrade_binary',
	timeout: 300000,
	expect: { '': {} }
});

const callInstallBinary = rpc.declare({
	object: 'luci.caddy',
	method: 'install_binary',
	timeout: 120000,
	expect: { '': {} }
});

function normalize(v) {
	return (v || '').replace(/^v/, '');
}

function renderStatus(st) {
	const spanTemp = '<em><span style="color:%s"><strong>%s %s</strong></span></em>';
	let html;

	if (st.running) {
		html = spanTemp.format('green', _('Caddy'), _('RUNNING'));
		if (st.version)
			html += '<br/>' + _('Version') + ': <span style="color:#CD853F;">%h</span>'.format(st.version);
		if (st.uptime)
			html += '<br/>' + _('Uptime') + ': <span style="color:#DA70D6;">%h</span>'.format(st.uptime);
		if (st.cpu)
			html += '     ' + _('CPU') + ': <span style="color:#6A5ACD;">%h</span>'.format(st.cpu);
		if (st.mem)
			html += '     ' + _('Memory') + ': <span style="color:#0000CD;">%h</span>'.format(st.mem);
	} else {
		html = spanTemp.format('red', _('Caddy'), _('NOT RUNNING'));
	}

	return html;
}


const UI_BUILD = 'UI build 2026-12-03.1';

return view.extend({
	statusData: {},
	latest: '',

	load() {
		return Promise.all([
			L.resolveDefault(callCaddyStatus(), {}),
			L.resolveDefault(callLatestVersion(), {})
		]);
	},

	pollStatus() {
		return L.resolveDefault(callCaddyStatus(), {}).then(st => {
			this.statusData = st || {};
			const el = document.getElementById('service_status');
			if (el)
				el.innerHTML = renderStatus(this.statusData);
		});
	},

	handleRefresh() {
		return Promise.all([
			L.resolveDefault(callCaddyStatus(), {}),
			L.resolveDefault(callLatestVersion(), {})
		]).then(res => {
			this.statusData = res[0] || {};
			this.latest = (res[1] && res[1].latest) || '';
			this.renderVersions();
			ui.addNotification(null, E('p', _('Status refreshed.')), 'info');
		});
	},

	handleRestart() {
		return fs.exec('/etc/init.d/caddy', ['restart']).then(() => {
			ui.addNotification(null, E('p', _('Service restarted successfully.')), 'info');
			return this.pollStatus();
		}).catch(err => {
			ui.addNotification(null, E('p', _('Failed to restart service: ') + err.message), 'error');
		});
	},

	handleUpgradeConfirm() {
		ui.showModal(_('Upgrade Caddy'), [
			E('p', _('Are you sure you want to upgrade the Caddy binary to the latest official release?')),
			E('p', _('The service will be interrupted briefly during the upgrade.')),
			E('div', { 'class': 'right' }, [
				E('button', {
					'class': 'cbi-button',
					'click': ui.hideModal
				}, _('Cancel')),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-positive',
					'click': ui.createHandlerFn(this, 'handleUpgrade')
				}, _('Upgrade'))
			])
		]);
	},

	handleUploadBinary() {
		const input = document.createElement('input');
		input.type = 'file';
		input.onchange = () => {
			const file = input.files[0];
			if (!file)
				return;
			ui.showModal(_('Upload Caddy Binary'), [
				E('p', {}, _('The binary is verified and atomically replaced after upload. The service will be restarted.')),
				E('p', {}, E('em', '%s (%.1f MB)'.format(file.name, file.size / 1048576))),
				E('div', { 'class': 'right' }, [
					E('button', {
						'class': 'cbi-button',
						'click': ui.hideModal
					}, _('Cancel')),
					' ',
					E('button', {
						'class': 'cbi-button cbi-button-positive',
						'click': ui.createHandlerFn(this, 'doUpload', file)
					}, _('Upload Binary'))
				])
			]);
		};
		input.click();
	},

	doUpload(file) {
		/* 走 cgi-upload 大文件通道（multipart 直传，支持原生进度） */
		const progress = E('div', { 'class': 'cbi-progressbar', 'title': '0%' },
			E('div', { 'style': 'width:0' }));

		ui.showModal(_('Upload Caddy Binary'), [
			progress,
			E('p', {}, E('em', '%s (%.1f MB)'.format(file.name, file.size / 1048576)))
		]);

		const data = new FormData();
		data.append('sessionid', rpc.getSessionID());
		data.append('filename', '/tmp/caddy/caddy-upload');
		data.append('filedata', file);

		return request.post('%s/cgi-upload'.format(L.env.cgi_base || ''), data, {
			timeout: 0,
			progress: (pev) => {
				const p = (pev.total > 0) ? (pev.loaded / pev.total * 100) : 0;
				progress.firstChild.style.width = '%.1f%%'.format(p);
				progress.title = '%.1f%%'.format(p);
			}
		}).then(res => {
			const reply = res.json();
			if (reply && reply.failure)
				throw new Error(reply.failure);
			ui.showModal(_('Upload Caddy Binary'), [
				E('p', {}, _('Installing…'))
			]);
			return L.resolveDefault(callInstallBinary(), { success: false, error: 'RPC error' });
		}).then(res => {
			ui.hideModal();
			if (res && res.success) {
				ui.addNotification(null, E('p', _('Binary uploaded and installed successfully.') + ' (' + (res.version || '') + ')'), 'info');
			} else {
				ui.addNotification(null, E('p', _('Install failed: %s').format((res && res.error) || '')), 'error');
			}
			return this.handleRefresh();
		}).catch(err => {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Upload failed: %s').format(err && err.message ? err.message : err)), 'error');
		});
	},

	handleUpgrade() {
		ui.showModal(_('Upgrading…'), [
			E('p', {}, E('em', _('Downloading and verifying the new binary. This may take a few minutes, please wait…')))
		]);

		return L.resolveDefault(callUpgradeBinary(), { success: false, error: 'RPC error' }).then(res => {
			ui.hideModal();
			if (res && res.success) {
				ui.addNotification(null, E('p', _('Upgrade successful.') + ' (' + (res.version || '') + ')'), 'info');
			} else {
				ui.addNotification(null, E('p', _('Upgrade failed: %s').format((res && res.error) || '')), 'error');
			}
			return this.handleRefresh();
		}).catch(err => {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Upgrade failed: %s').format(err.message)), 'error');
		});
	},

	versionHtml() {
		const current = (this.statusData && this.statusData.version) || '';
		const latest = this.latest ? ('v' + this.latest) : '';
		const outdated = current && this.latest && normalize(current) !== this.latest;

		return [
			_('Current Version') + ': <span style="color:#CD853F;">%h</span>'.format(current || '-'),
			'<br/>',
			_('Latest Version') + ': <span style="color:%s">%h</span>'.format(latest ? (outdated ? '#FF8C00' : '#2E8B57') : '#808080', latest || _('Failed to fetch')),
			outdated ? ' <em><span style="color:#FF8C00">(%s)</span></em>'.format(_('New version available')) : ''
		].join('');
	},

	renderVersions() {
		const el = document.getElementById('version_info');
		if (el)
			el.innerHTML = this.versionHtml();
	},

	render(data) {
		this.statusData = data[0] || {};
		this.latest = (data[1] && data[1].latest) || '';

		poll.add(L.bind(this.pollStatus, this));

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('Caddy Status')),
			E('div', { 'class': 'cbi-map-descr' },
				_('Caddy is a scalable server platform with automatic HTTPS, a fast and extensible multi-platform HTTP/1-2-3 web server.') +
				'<br/>' + _('Project URL') + ': <a href="https://github.com/caddyserver/caddy" target="_blank">github.com/caddyserver/caddy</a>' +
				'  ' + _('Documentation') + ': <a href="https://caddyserver.com/docs/" target="_blank">caddyserver.com/docs/</a>'),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Service')),
				E('p', { 'id': 'service_status' }, renderStatus(this.statusData)),
				E('div', {}, [
					E('button', {
						'class': 'cbi-button cbi-button-apply',
						'click': ui.createHandlerFn(this, 'handleRestart')
					}, _('Restart Service')),
					' ',
					E('button', {
						'class': 'cbi-button',
						'click': ui.createHandlerFn(this, 'handleRefresh')
					}, _('Refresh'))
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Version Management')),
				E('p', { 'id': 'version_info' }, this.versionHtml()),
				E('div', {}, [
					E('button', {
						'class': 'cbi-button cbi-button-positive',
						'click': ui.createHandlerFn(this, 'handleUpgradeConfirm')
					}, _('One-click Upgrade')),
					' ',
					E('button', {
						'class': 'cbi-button',
						'click': ui.createHandlerFn(this, 'handleUploadBinary')
					}, _('Upload Binary'))
				]),
				E('p', { 'class': 'cbi-section-descr' },
					_('Downloads the official binary from the Caddy GitHub release, verifies the sha256 checksum and replaces it atomically. The old binary is kept if any step fails.'))
			]),
			E('p', { 'style': 'text-align:right;color:#aaa;font-size:11px' }, UI_BUILD)
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
