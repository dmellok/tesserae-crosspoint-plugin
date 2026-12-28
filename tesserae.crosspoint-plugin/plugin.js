// Tesserae Dashboard: pairs this reader with a Tesserae server and stores the
// server URL, device id and token where device.json reads them. The reader
// itself needs no code: device.json downloads the frame on every sleep.
CrossPoint.registerPlugin(async (container, api) => {
	const PLUGIN = 'tesserae';
	const KIND = 'crosspoint_gray';
	const configPath = api.dir + '/config.json';
	const tokenPath = api.dir + '/token.json';
	// Native portrait panel sizes. The server renders the frame at exactly
	// this size, so the sleep screen draws it without scaling or dithering.
	const PANELS = { X4: [480, 800], X3: [528, 792] };
	const POLL_LIMIT_MS = 10 * 60 * 1000;

	container.innerHTML = `
		<h2>Tesserae Dashboard</h2>
		<p id="ts-status">Loading…</p>
		<div class="setting-row">
			<span class="setting-name">Server URL</span>
			<span class="setting-control"><input id="ts-server" type="url" placeholder="http://192.168.1.20:8000"></span>
		</div>
		<div class="setting-row">
			<span class="setting-name">Reader</span>
			<span class="setting-control">
				<select id="ts-model">
					<option value="X4">Xteink X4 (480 × 800)</option>
					<option value="X3">Xteink X3 (528 × 792)</option>
					<option value="custom">Custom size</option>
				</select>
			</span>
		</div>
		<div id="ts-custom" hidden>
			<div class="setting-row">
				<label for="ts-width" class="setting-name">Width (px)</label>
				<input id="ts-width" type="number" min="1" step="1" placeholder="684">
			</div>
			<div class="setting-row">
				<label for="ts-height" class="setting-name">Height (px)</label>
				<input id="ts-height" type="number" min="1" step="1" placeholder="1216">
			</div>
			<p>Enter the sleep image size before registering a new reader. Pairing again keeps existing server settings.</p>
		</div>
		<div class="setting-row">
			<button class="btn-small btn-add" id="ts-pair" type="button">Pair</button>
			<button class="btn-small" id="ts-fetch" type="button" disabled>Fetch now</button>
			<button class="btn-small" id="ts-forget" type="button" disabled>Forget pairing</button>
		</div>
		<details>
			<summary>Pair with a code instead</summary>
			<p>In Tesserae, open Settings → Devices and generate a pairing code, then enter it here.</p>
			<div class="setting-row">
				<span class="setting-name">Pairing code</span>
				<span class="setting-control"><input id="ts-code" inputmode="numeric" maxlength="6" placeholder="123456"></span>
			</div>
			<div class="setting-row">
				<button class="btn-small" id="ts-code-pair" type="button">Pair with code</button>
			</div>
		</details>
		<p>Once paired, set <b>Settings → Display → Sleep Screen</b> to <b>Custom</b>. Each time the reader sleeps it joins Wi-Fi
		and downloads the current dashboard to <code>/sleep.bmp</code>. If the download fails, the last dashboard stays on the screen.
		<b>Home → Plugins → Tesserae Dashboard</b> lists your dashboards so you can pick one on the reader.</p>
	`;

	const $ = (id) => container.querySelector('#' + id);
	const status = $('ts-status');
	const serverInput = $('ts-server');
	const modelSelect = $('ts-model');
	const pairButton = $('ts-pair');
	const fetchButton = $('ts-fetch');
	const forgetButton = $('ts-forget');
	const codeInput = $('ts-code');
	const codePairButton = $('ts-code-pair');

	let config = {};
	let token = '';
	let pollTimer = null;

	function setStatus(message) {
		status.textContent = message;
	}

	async function readJson(path) {
		try {
			const response = await fetch('/download?path=' + encodeURIComponent(path));
			if (!response.ok) return null;
			return await response.json();
		} catch {
			return null;
		}
	}

	function writeJson(path, value) {
		const text = JSON.stringify(value);
		const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(text)));
		return api.writeFile(path, b64);
	}

	function normaliseServer(value) {
		let url = value.trim().replace(/\/+$/, '');
		if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
		return url;
	}

	// The firmware hands each plugin a stable 64-hex id derived from an NVS
	// secret, so a reinstall or SD swap re-pairs as the same device. The MAC
	// is in the locally administered 02: range so it can't match real hardware.
	async function deviceIdentity() {
		const response = await fetch('/api/status?plugin=' + PLUGIN);
		const info = response.ok ? await response.json() : {};
		const hex = String(info.deviceId || '');
		if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('this firmware does not report a plugin device id');
		const mac = ['02'].concat(hex.slice(6, 16).match(/../g)).join(':');
		return {
			deviceId: 'crosspoint_' + hex.slice(0, 6),
			mac,
			model: info.device === 'X3' ? 'X3' : 'X4',
			fwVersion: String(info.version || ''),
		};
	}

	function render() {
		const paired = Boolean(token && config.server && config.device_id);
		fetchButton.disabled = !paired;
		forgetButton.disabled = !paired;
		if (paired) {
			setStatus('Paired with ' + config.server + ' as ' + config.device_id + '.');
		} else if (config.server) {
			setStatus('Not paired. Press Pair, then approve the reader in Tesserae.');
		} else {
			setStatus('Enter your Tesserae server URL and press Pair.');
		}
	}

	function showSizeInputs() {
		$('ts-custom').hidden = modelSelect.value !== 'custom';
	}

	function selectedPanel() {
		const model = modelSelect.value;
		const [panel_w, panel_h] = model === 'custom'
			? [$('ts-width').valueAsNumber, $('ts-height').valueAsNumber]
			: PANELS[model];
		if (![panel_w, panel_h].every(n => Number.isSafeInteger(n) && n > 0)) {
			throw new Error('Enter a positive whole number for each dimension.');
		}
		// A 4-bit BMP has a 118-byte header and palette, and rows padded to
		// four bytes. Stay inside the sleep event download limit.
		if (118 + 4 * Math.ceil(panel_w / 8) * panel_h >= 1_000_000) {
			throw new Error('The sleep image must be smaller than 1 MB. Choose a smaller size.');
		}
		return { model, panel_w, panel_h };
	}

	async function saveConfig(identity, server, panel) {
		config = {
			server,
			device_id: identity.deviceId,
			...panel,
			fw_version: identity.fwVersion,
		};
		await writeJson(configPath, config);
	}

	async function saveToken(value) {
		token = value;
		await writeJson(tokenPath, { token: value });
	}

	function stopPolling() {
		if (pollTimer) clearTimeout(pollTimer);
		pollTimer = null;
	}

	function discoverBody(identity, panel) {
		return JSON.stringify({
			device_id: identity.deviceId,
			kind: KIND,
			panel_w: panel.panel_w,
			panel_h: panel.panel_h,
			fw_version: identity.fwVersion,
			mac: identity.mac,
		});
	}

	async function pair() {
		stopPolling();
		const server = normaliseServer(serverInput.value);
		if (!server) {
			setStatus('Enter your Tesserae server URL first.');
			return;
		}
		serverInput.value = server;
		pairButton.disabled = true;
		try {
			const panel = selectedPanel();
			const identity = await deviceIdentity();
			if (server !== config.server) await saveToken('');
			await saveConfig(identity, server, panel);
			const started = Date.now();
			const attempt = async () => {
				let response;
				try {
					response = await api.relay(
						'POST',
						server + '/api/v1/device/discover',
						{ 'Content-Type': 'application/json' },
						discoverBody(identity, panel),
					);
				} catch (error) {
					setStatus('Could not reach ' + server + ': ' + error.message);
					pairButton.disabled = false;
					return;
				}
				if (response.status < 200 || response.status >= 300) {
					setStatus('Tesserae answered HTTP ' + response.status + ': ' + (response.body || '').slice(0, 200));
					pairButton.disabled = false;
					return;
				}
				const data = JSON.parse(response.body || '{}');
				if (data.registered && data.device_token) {
					await saveToken(data.device_token);
					pairButton.disabled = false;
					render();
					return;
				}
				if (Date.now() - started > POLL_LIMIT_MS) {
					setStatus('Still waiting for approval. Press Pair again once the reader is registered in Tesserae.');
					pairButton.disabled = false;
					return;
				}
				setStatus('Approve "' + identity.deviceId + '" in Tesserae under Settings → Devices. Keep this page open…');
				const retryS = Math.min(Math.max(Number(data.retry_after_s) || 5, 3), 30);
				pollTimer = setTimeout(attempt, retryS * 1000);
			};
			await attempt();
		} catch (error) {
			setStatus('Pairing failed: ' + error.message);
			pairButton.disabled = false;
		}
	}

	async function pairWithCode() {
		stopPolling();
		const server = normaliseServer(serverInput.value);
		const code = codeInput.value.trim();
		if (!server || !/^\d{6}$/.test(code)) {
			setStatus('Enter the server URL and the 6-digit pairing code.');
			return;
		}
		serverInput.value = server;
		codePairButton.disabled = true;
		try {
			const panel = selectedPanel();
			const identity = await deviceIdentity();
			await saveConfig(identity, server, panel);
			const response = await api.relay(
				'POST',
				server + '/api/v1/device/register',
				{ 'Content-Type': 'application/json', 'X-Pairing-Code': code },
				discoverBody(identity, panel),
			);
			const data = JSON.parse(response.body || '{}');
			if (response.status >= 200 && response.status < 300 && data.device_token) {
				await saveToken(data.device_token);
				codeInput.value = '';
				render();
			} else {
				setStatus('Code pairing failed (HTTP ' + response.status + '): ' + (data.error || response.body || '').slice(0, 200));
			}
		} catch (error) {
			setStatus('Code pairing failed: ' + error.message);
		} finally {
			codePairButton.disabled = false;
		}
	}

	// Downloads the current frame to /sleep.bmp now, so the next sleep shows
	// it even if Wi-Fi is unavailable then.
	async function fetchNow() {
		fetchButton.disabled = true;
		setStatus('Fetching the current dashboard…');
		try {
			await api.fetchToSd(
				config.server + '/api/v1/device/' + config.device_id + '/frame.bmp?button=refresh',
				'/sleep.bmp',
				{ Authorization: 'Bearer ' + token },
			);
			setStatus('Saved to /sleep.bmp. It shows the next time the reader sleeps.');
		} catch (error) {
			const code = error.result && error.result.status;
			if (code === 401 || code === 403) {
				setStatus('Tesserae refused the token. Forget the pairing and pair again.');
			} else {
				setStatus('Fetch failed: ' + error.message);
			}
		} finally {
			fetchButton.disabled = false;
		}
	}

	async function forget() {
		stopPolling();
		await saveToken('');
		render();
	}

	pairButton.addEventListener('click', pair);
	codePairButton.addEventListener('click', pairWithCode);
	fetchButton.addEventListener('click', fetchNow);
	forgetButton.addEventListener('click', forget);

	config = (await readJson(configPath)) || {};
	token = ((await readJson(tokenPath)) || {}).token || '';
	serverInput.value = config.server || '';
	modelSelect.addEventListener('change', showSizeInputs);
	if (config.model === 'custom') {
		modelSelect.value = 'custom';
		$('ts-width').value = config.panel_w || '';
		$('ts-height').value = config.panel_h || '';
	} else if (config.model && PANELS[config.model]) {
		modelSelect.value = config.model;
	} else {
		try {
			modelSelect.value = (await deviceIdentity()).model;
		} catch {
			// Older firmware without a plugin device id; Pair reports it.
		}
	}
	showSizeInputs();
	render();
});
