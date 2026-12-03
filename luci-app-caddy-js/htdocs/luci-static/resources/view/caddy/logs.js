'use strict';
'require dom';
'require poll';
'require rpc';
'require ui';
'require view';

const callGetLog = rpc.declare({
	object: 'luci.caddy',
	method: 'get_log',
	expect: { '': {} }
});

const callClearLog = rpc.declare({
	object: 'luci.caddy',
	method: 'clear_log',
	expect: { '': {} }
});

const callAcmeLog = rpc.declare({
	object: 'luci.caddy',
	method: 'acme_log',
	expect: { '': {} }
});

const UI_BUILD = 'UI build 2026-12-04.1';
const MAX_ROWS = 50;

function fmtTime(ts) {
	const d = new Date(ts * 1000);
	const p = (n) => (n < 10 ? '0' + n : '' + n);
	return '%s-%s %s:%s:%s'.format(p(d.getMonth() + 1), p(d.getDate()),
		p(d.getHours()), p(d.getMinutes()), p(d.getSeconds()));
}

function fmtDuration(ms) {
	if (ms == null || isNaN(ms))
		return '-';
	return (ms >= 1000) ? '%.2f s'.format(ms / 1000) : '%.1f ms'.format(ms);
}

function statusColor(code) {
	if (code >= 500) return '#DC143C';
	if (code >= 400) return '#FF8C00';
	if (code >= 300) return '#1E90FF';
	if (code >= 200) return '#2E8B57';
	return '#808080';
}

function levelColor(level) {
	if (level === 'error') return '#DC143C';
	if (level === 'warn') return '#FF8C00';
	return '#808080';
}

return view.extend({
	paused: false,
	logPath: '',
	data: { requests: [], runtime: [], raw: [] },

	load() {
		return L.resolveDefault(callGetLog(), { log: '', path: '' });
	},

	parse(text) {
		const requests = [], runtime = [], raw = [];
		for (const line of (text || '').split('\n')) {
			const t = line.trim();
			if (!t)
				continue;
			try {
				const o = JSON.parse(t);
				/* 访问日志：logger 形如 http.log.access.logN（2.11 嵌套格式）或扁平旧格式 */
				if ((o.logger && String(o.logger).indexOf('http.log.access') === 0) ||
				    ((o.request || o.req) && o.status != null)) {
					const req = o.request || o.req || {};
					requests.push({
						ts: o.ts,
						status: o.status,
						method: req.method || o.method || '',
						host: req.host || o.host || '',
						uri: req.uri || o.uri || '',
						remote_ip: req.remote_ip || req.client_ip || o.remote_ip || '',
						duration_ms: (o.duration != null) ? (o.duration * 1000) : o.duration_ms
					});
				} else {
					runtime.push(o);
				}
			} catch (e) {
				raw.push(t);
			}
		}
		requests.reverse();	/* 最新在上 */
		return { requests: requests, runtime: runtime, raw: raw };
	},

	acme: { log: '', path: '/tmp/caddy/acme-task.log', state: 'none', message: '' },

	fetchLog() {
		if (this.paused)
			return;
		return Promise.all([
			L.resolveDefault(callGetLog(), { log: '', path: '' }),
			L.resolveDefault(callAcmeLog(), {})
		]).then(res => {
			if (res[0].path)
				this.logPath = res[0].path;
			this.data = this.parse(res[0].log || '');
			this.acme = res[1] || this.acme;
			this.renderAll();
		});
	},

	handleTogglePause() {
		this.paused = !this.paused;
		const btn = document.getElementById('log_pause');
		if (btn)
			btn.textContent = this.paused ? _('Resume Refresh') : _('Pause Refresh');
	},

	handleClearLog() {
		return L.resolveDefault(callClearLog(), {}).then(() => this.fetchLog());
	},

	renderAll() {
		const infoEl = document.getElementById('log_info');
		const reqEl = document.getElementById('log_requests');
		const runEl = document.getElementById('log_runtime');
		if (!reqEl || !runEl || !infoEl)
			return;

		const statusSel = document.getElementById('log_filter_status');
		const searchEl = document.getElementById('log_filter_search');
		const statusMode = statusSel ? statusSel.value : 'all';
		const q = (searchEl && searchEl.value ? searchEl.value : '').toLowerCase();

		const reqs = this.data.requests;
		const errors = reqs.filter(r => r.status >= 400).length;

		let filtered = reqs;
		if (statusMode === 'error')
			filtered = filtered.filter(r => r.status >= 400);
		else if (statusMode === 'success')
			filtered = filtered.filter(r => r.status >= 200 && r.status < 300);
		if (q)
			filtered = filtered.filter(r =>
				String(r.host || '').toLowerCase().includes(q) ||
				String(r.uri || '').toLowerCase().includes(q) ||
				String(r.remote_ip || '').toLowerCase().includes(q));

		dom.content(infoEl, _('Total %d requests (%d errors), showing the latest %d.')
			.format(reqs.length, errors, Math.min(MAX_ROWS, filtered.length)));

		/* 请求日志表格 */
		const rows = [];
		for (const r of filtered.slice(0, MAX_ROWS)) {
			rows.push(E('tr', { 'style': 'border-bottom:1px solid rgba(0,0,0,0.08)' }, [
				E('td', { 'style': 'padding:3px 8px;white-space:nowrap' }, fmtTime(r.ts || 0)),
				E('td', { 'style': 'padding:3px 8px;font-weight:bold;color:%s'.format(statusColor(r.status)) },
					String(r.status != null ? r.status : '-')),
				E('td', { 'style': 'padding:3px 8px;white-space:nowrap' }, String(r.method || '-')),
				E('td', { 'style': 'padding:3px 8px' }, String(r.host || '-')),
				E('td', {
					'style': 'padding:3px 8px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap',
					'title': String(r.uri || '')
				}, String(r.uri || '-')),
				E('td', { 'style': 'padding:3px 8px;white-space:nowrap' }, String(r.remote_ip || '-')),
				E('td', { 'style': 'padding:3px 8px;white-space:nowrap' }, fmtDuration(r.duration_ms))
			]));
		}
		if (rows.length === 0)
			rows.push(E('tr', {}, E('td', { 'colspan': 7, 'style': 'padding:8px' }, E('em', _('No log data.')))));

		dom.content(reqEl, E('table', { 'style': 'width:100%;border-collapse:collapse;font-size:0.9em' }, [
			E('thead', {}, E('tr', { 'style': 'border-bottom:1px solid rgba(0,0,0,0.25)' }, [
				E('th', { 'style': 'padding:4px 8px;text-align:left;white-space:nowrap' }, _('Time')),
				E('th', { 'style': 'padding:4px 8px;text-align:left' }, _('Status')),
				E('th', { 'style': 'padding:4px 8px;text-align:left' }, _('Method')),
				E('th', { 'style': 'padding:4px 8px;text-align:left' }, _('Host')),
				E('th', { 'style': 'padding:4px 8px;text-align:left' }, _('Path')),
				E('th', { 'style': 'padding:4px 8px;text-align:left;white-space:nowrap' }, _('Source')),
				E('th', { 'style': 'padding:4px 8px;text-align:left;white-space:nowrap' }, _('Duration'))
			])),
			E('tbody', {}, rows)
		]));

		/* 运行日志 + 非 JSON 原文 */
		const runRows = [];
		for (const o of this.data.runtime.slice(-Math.max(0, MAX_ROWS - Math.min(MAX_ROWS, this.data.raw.length)))) {
			runRows.push(E('div', { 'style': 'padding:2px 4px;font-size:0.9em;word-break:break-all' }, [
				E('span', { 'style': 'color:#808080;white-space:nowrap' }, fmtTime(o.ts || 0) + '  '),
				E('span', { 'style': 'color:%s;font-weight:bold;white-space:nowrap'.format(levelColor(o.level)) },
					String(o.level || 'info') + '  '),
				E('span', {}, String(o.msg || ''))
			]));
		}
		for (const t of this.data.raw.slice(-MAX_ROWS)) {
			runRows.push(E('div', { 'style': 'padding:2px 4px;font-size:0.85em;color:#808080;word-break:break-all' }, t));
		}
		if (runRows.length === 0)
			runRows.push(E('em', { 'style': 'color:#808080' }, _('No log data.')));

		dom.content(runEl, runRows);

		/* acme.sh 日志（证书申请/续期状态与输出） */
		const acmeEl = document.getElementById('log_acme');
		const acmeInfo = document.getElementById('log_acme_info');
		if (acmeEl && acmeInfo) {
			const task = this.acme || { state: 'none' };
			let stateText = '', color = '#808080';
			if (task.state == 'pending') {
				stateText = _('Pending…'); color = '#FF8C00';
			} else if (task.state == 'failed') {
				stateText = _('Failed: %s').format(task.message || ''); color = '#DC143C';
			} else if (task.state == 'ok') {
				stateText = _('Certificate issued successfully.'); color = '#2E8B57';
			} else {
				stateText = _('No log data.');
			}
			dom.content(acmeInfo, [
				E('span', { 'style': 'font-weight:bold' }, _('Certificate task') + ': '),
				E('span', { 'style': 'color:' + color }, stateText),
				'  ',
				E('span', { 'style': 'color:#808080' }, this.acme.path || '')
			]);
			acmeEl.textContent = (this.acme.log || '').trim();
		}
	},

	render(data) {
		this.logPath = (data && data.path) || '/tmp/caddy/requests.log';
		this.data = this.parse((data && data.log) || '');

		poll.add(L.bind(this.fetchLog, this));

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, '%s - %s'.format(_('Caddy'), _('Log Data'))),

			E('div', { 'class': 'cbi-section' }, [
				E('div', { 'style': 'margin-bottom:8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center' }, [
					E('button', {
						'id': 'log_pause',
						'class': 'cbi-button',
						'click': ui.createHandlerFn(this, 'handleTogglePause')
					}, _('Pause Refresh')),
					E('button', {
						'class': 'cbi-button cbi-button-negative',
						'click': ui.createHandlerFn(this, 'handleClearLog')
					}, _('Clear Log'))
				]),
				E('p', { 'style': 'margin:4px 0' }, [
					_('Log Path') + ': ',
					E('strong', {}, this.logPath),
					E('br'),
					E('span', { 'style': 'color:#808080' },
						_('View the original file in the terminal if you need the full content.'))
				]),
				E('p', { 'id': 'log_info', 'style': 'margin:4px 0' }, ''),
				E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0' }, [
					E('select', {
						'id': 'log_filter_status',
						'class': 'cbi-input-select',
						'change': ui.createHandlerFn(this, 'renderAll')
					}, [
						E('option', { 'value': 'all' }, _('All')),
						E('option', { 'value': 'error' }, _('Errors only (4xx/5xx)')),
						E('option', { 'value': 'success' }, _('Success only (2xx)'))
					]),
					E('input', {
						'id': 'log_filter_search',
						'type': 'text',
						'class': 'cbi-input-text',
						'placeholder': _('Search (host / IP / path)'),
						'style': 'max-width:320px',
						'input': ui.createHandlerFn(this, 'renderAll')
					})
				]),

				E('h3', {}, _('Requests')),
				E('div', { 'style': 'overflow-x:auto' }, [ E('div', { 'id': 'log_requests' }, '') ]),

				E('h3', {}, _('Runtime Log')),
				E('div', { 'id': 'log_runtime', 'style': 'background:rgba(0,0,0,0.03);border-radius:4px;padding:6px' }, ''),

				E('h3', {}, _('acme.sh Log')),
				E('p', { 'id': 'log_acme_info', 'style': 'margin:4px 0' }, ''),
				E('pre', {
					'id': 'log_acme',
					'style': 'background:rgba(0,0,0,0.03);border-radius:4px;padding:6px;white-space:pre-wrap;word-break:break-all;max-height:30em;overflow:auto;font-size:0.85em'
				}, '')
			]),

			E('p', { 'style': 'text-align:right;color:#aaa;font-size:11px' }, UI_BUILD)
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
