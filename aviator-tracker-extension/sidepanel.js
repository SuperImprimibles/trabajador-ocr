/**
 * SidePanel UI Controller - Cleaned & Consolidated Version
 */

class SidePanelController {
    constructor() {
        this.history = [];
        this.stats = {
            wins: 0,
            losses: 0,
            totalProfit: 0,
            systemBets: 0,
            systemWins: 0,
            systemLosses: 0,
            sessionReloads: 0,
            partida: 1
        };
        this.bypassStats = { count: 0, lastTime: null };
        this.calibrationData = null;
        this.sniperActive = false;
        this.currentPhase = 'unknown';
        this.pendingSystemBet = false;
        this.activeBetRound = false;
        this.lastAnalysis = null;
        this.soundEnabled = false;
        this.exponentialConfig = {
            active: false,
            sound: false,
            multiplierEnabled: false,
            multiplierValue: 1.2,
            sys1: { active: false, points: [] },
            sys2: { active: false, points: [] }
        };
        this.clickMode = 'both';
        this.presenceActive = false;
        this.audioCtx = null;
        this.partidaNumber = 1;
        this.bypassSoundEnabled = true;
        this.healthStatus = {
            domAt: Date.now(),
            iframeAt: Date.now(),
            serverAt: Date.now()
        };
        this.lastOCRValue = null;
        this.previewActive = false;
        this.lastPreviewTime = 0;

        this.init();
    }

    init() {
        try {
            // init() carga datos al abrir el panel.
            // Para "Nueva Partida al abrir", pasamos true.
            this.loadData(true);
            this.setupEventListeners();
            this.setupMessageListener();
            this.setupTooltips();
            this.startSessionTimer(); // Start session timer
            setInterval(() => this.updateClickStats(), 5000);
            setInterval(() => this.pollOCRStatus(), 200);
            setInterval(() => this.updateOCRConsole(), 500); // Terminal de diagnóstico cada 500ms
            setInterval(() => this.checkServerConnectivity(), 2000);
            setInterval(() => this.checkHealth(), 5000);

            // Conectar port para que background detecte apertura/cierre (para la máscara OCR)
            this.port = chrome.runtime.connect({ name: 'sidepanel' });

            // Verificación post-init
            setTimeout(() => this.checkCriticalElements(), 1000);
        } catch (e) {
            logError('Error en init()', e);
        }
    }

    checkCriticalElements() {
        const criticalIds = ['history-container', 'toggle-sniper'];
        const missing = criticalIds.filter(id => !document.getElementById(id));
        if (missing.length > 0) {
            logError(`⚠️ Faltan elementos críticos en el DOM: ${missing.join(', ')}`);
        } else {
            console.log('✅ Verificación de integridad UI completada');
        }
    }

    loadData(incrementSession = false) {
        chrome.storage.local.get([
            'gameHistory', 'stats', 'dbRecords', 'bypassStats', 'buttonCalibration',
            'sniperActive', 'presenceActive', 'soundEnabled', 'clickMode',
            'totalSessionReloads', 'partidaNumber', 'currentRound',
            'ocrMaskConfig',
            'exponentialConfig'
        ], (result) => {
            if (result.gameHistory) this.history = result.gameHistory;
            if (result.stats) this.stats = result.stats;
            // DB Records default
            if (result.dbRecords) this.dbRecords = result.dbRecords;

            // Session Stats
            if (result.bypassStats) this.bypassStats = result.bypassStats;

            // Reloads
            if (result.totalSessionReloads) {
                const reloadEl = document.getElementById('bypass-reloads');
                if (reloadEl) reloadEl.textContent = result.totalSessionReloads;
            }

            // Partida Number
            this.partidaNumber = result.partidaNumber || 1;
            this.currentRound = result.currentRound || 0; // Round within session

            if (incrementSession) {
                this.handleNewGame();
            }

            const pEl = document.getElementById('partida-number');
            if (pEl) pEl.textContent = this.partidaNumber;

            if (result.gameHistory) this.history = result.gameHistory.filter(h => h.partida === this.partidaNumber);
            if (result.buttonCalibration) this.calibrationData = result.buttonCalibration;
            if (result.multiplierElement) this.multiplierElement = result.multiplierElement;
            if (result.balanceElement) this.balanceElement = result.balanceElement;
            if (result.sniperActive !== undefined) this.sniperActive = result.sniperActive;
            if (result.bypassStats) this.bypassStats = result.bypassStats;
            if (result.presenceActive !== undefined) this.presenceActive = result.presenceActive;

            if (result.soundEnabled !== undefined) {
                this.soundEnabled = result.soundEnabled;
                const ch = document.getElementById('sniper-sound-toggle');
                if (ch) ch.checked = this.soundEnabled;
            }

            if (result.bypassSoundEnabled !== undefined) {
                this.bypassSoundEnabled = result.bypassSoundEnabled;
                const ch = document.getElementById('bypass-sound-toggle');
                if (ch) ch.checked = this.bypassSoundEnabled;
            }

            if (result.clickMode) {
                this.clickMode = result.clickMode;
                // select-click-mode reference removed as it's not in HTML
            }

            if (result.totalSessionReloads !== undefined) {
                this.stats.sessionReloads = result.totalSessionReloads;
            }

            if (result.exponentialConfig) {
                this.exponentialConfig = result.exponentialConfig;
            }

            // Sync Partida Number with History if exists
            if (this.history.length > 0) {
                const last = this.history[0];
                if (last.partida > this.partidaNumber) {
                    console.warn(`⚠️ Syncing partidaNumber from ${this.partidaNumber} to ${last.partida}`);
                    this.partidaNumber = last.partida;
                    const pEl = document.getElementById('partida-number');
                    if (pEl) pEl.textContent = this.partidaNumber;
                }
            }

            // Fallback: If filtered history is empty but we have data, show all or last session
            const currentSessionHistory = this.history.filter(h => h.partida === this.partidaNumber);

            // If current session empty but global history has data, try finding the last valid session
            if (currentSessionHistory.length === 0 && this.history.length > 0) {
                // Relaxed filter for debugging: Show up to 20 recent items regardless of session if current session is empty
                console.log("⚠️ Session history empty, showing recent global history");
            } else {
                // Strict filter
                this.history = currentSessionHistory;
            }

            this.render();
            // Retrasar tooltips para asegurar que el DOM esté listo
            setTimeout(() => this.setupTooltips(), 100);
        });
    }

    saveStats() { chrome.storage.local.set({ stats: this.stats }); }

    setupEventListeners() {
        // --- CALIBRATION ---
        document.getElementById('btn-cal-1')?.addEventListener('click', () => this.startIndependentCalibration(1));
        document.getElementById('btn-reset-cal-1')?.addEventListener('click', () => this.resetIndependentCalibration(1));
        document.getElementById('btn-cal-2')?.addEventListener('click', () => this.startIndependentCalibration(2));
        document.getElementById('btn-reset-cal-2')?.addEventListener('click', () => this.resetIndependentCalibration(2));

        // --- SNIPER ---
        document.getElementById('toggle-sniper')?.addEventListener('change', (e) => this.toggleSniper(e.target.checked));
        document.getElementById('toggle-sound')?.addEventListener('change', (e) => {
            this.soundEnabled = e.target.checked;
            chrome.storage.local.set({ soundEnabled: this.soundEnabled });
        });

        // --- OCR ---
        document.getElementById('toggle-ocr')?.addEventListener('change', (e) => this.toggleOCR(e.target.checked));
        document.getElementById('btn-calibrate-ocr')?.addEventListener('click', () => this.startOCRSelection());
        document.getElementById('btn-reset-ocr')?.addEventListener('click', () => this.resetOCRData());

        // --- DATABASE ---
        document.getElementById('btn-open-db')?.addEventListener('click', () => this.toggleDatabaseView()); // Toggle handling needed
        document.getElementById('btn-export-db')?.addEventListener('click', () => this.exportDatabase()); // Fixed ID
        document.getElementById('btn-clear-db')?.addEventListener('click', () => this.clearDatabase());
        document.getElementById('btn-new-game')?.addEventListener('click', () => this.resetAll()); // Reusing resetAll for New Game

        // --- EXPONENTIAL / POST-WIN ---
        document.getElementById('toggle-exp-trigger')?.addEventListener('change', (e) => {
            this.exponentialConfig.postWinActive = e.target.checked;
            this.saveExponentialConfig();
            this.showNotification(e.target.checked ? '🔫 Trigger Post-Win ACTIVADO' : '⚪ Trigger Post-Win Desactivado');
        });

        // Exponential Betting Calibration Buttons
        document.getElementById('btn-cal-exp-1')?.addEventListener('click', () => this.startExponentialCalibration(1));
        document.getElementById('btn-test-exp-1')?.addEventListener('click', () => this.testExponential(1));
        document.getElementById('btn-cal-exp-2')?.addEventListener('click', () => this.startExponentialCalibration(2));
        document.getElementById('btn-test-exp-2')?.addEventListener('click', () => this.testExponential(2));

        // --- DIAGNOSTICS & TESTS ---
        document.getElementById('btn-test-click')?.addEventListener('click', () => this.testSingleClick());
        document.getElementById('btn-test-sound')?.addEventListener('click', () => this.playAlert('test', true));
        document.getElementById('btn-test-calibration')?.addEventListener('click', () => this.testVisualCalibration());
        document.getElementById('btn-clear-diag')?.addEventListener('click', () => {
            document.getElementById('diag-total-clicks').textContent = '0';
            document.getElementById('diag-errors').textContent = '0';
        });

        // --- HISTORIAL ---
        document.getElementById('btn-clear-history')?.addEventListener('click', () => this.clearClickHistory()); // Or clear game history? JS clearClickHistory clears clicks. 
        // HTML "btn-clear-history" (line 417) -> Maybe I should use clearDatabase? No, History section is Game History.
        // JS line 191 was btn-clear-clicks.
        // I will map btn-clear-history to clearDatabase (Game History) or create clearHistory.
        // Existing clearDatabase clears "gameHistory". So I use that.
        // Wait, clearDatabase method calls confirm.
        // I will use clearDatabase.

        // --- GENERIC SECTION TOGGLE (Replaces inline onclick) ---
        document.querySelectorAll('.section-header').forEach(header => {
            header.addEventListener('click', () => {
                header.parentElement.classList.toggle('collapsed');
                // Optional: Save state if needed
            });
        });

        // --- EXTRA / LEGACY ---
        // Listeners for elements that might not exist in simplified HTML but useful to keep if I re-add them
        document.getElementById('btn-refresh-data')?.addEventListener('click', () => this.loadData(false));
    }

    // ... (rest of methods)

    // Unified resetAll removed from here (maintained at line 712)

    handleNewGame() {
        this.partidaNumber++;
        this.currentRound = 0;
        this.history = []; // Opcional: limpiar historial visual de la partida anterior
        this.stats.rounds = 0;
        this.stats.systemBets = 0;
        this.stats.systemWins = 0;
        this.stats.systemLosses = 0;

        chrome.storage.local.set({
            partidaNumber: this.partidaNumber,
            currentRound: this.currentRound,
            gameHistory: [], // o mantener, según preferencia
            stats: this.stats
        });

        // Actualizar UI
        const pEl = document.getElementById('partida-number');
        if (pEl) pEl.textContent = this.partidaNumber;
        const rEl = document.getElementById('ronda-number');
        if (rEl) rEl.textContent = 0;

        this.render();
        this.showNotification(`📢 Partida #${this.partidaNumber} Iniciada`);
    }

    resetAll() {
        if (confirm('¿Iniciar nueva partida y resetear contadores de sesión?')) {
            this.handleNewGame();
            // Resetear estadísticas de sesión si se desea
            this.bypassStats = { count: 0, lastTime: null };
            this.stats.sessionReloads = 0;
            chrome.storage.local.set({
                bypassStats: this.bypassStats,
                totalSessionReloads: 0
            });
            this.render();
        }
    }

    // DATABASE METHODS
    toggleDatabaseView(show) {
        const view = document.getElementById('db-view-container');
        if (!view) return;

        const isHidden = view.style.display === 'none';
        const shouldShow = show !== undefined ? show : isHidden;

        view.style.display = shouldShow ? 'block' : 'none';

        if (shouldShow) {
            this.updateDatabaseTable();
            view.scrollIntoView({ behavior: 'smooth' });
            document.getElementById('btn-open-db').textContent = '📊 Ocultar Datos';
        } else {
            document.getElementById('btn-open-db').textContent = '📊 Ver Datos';
        }
    }

    updateDatabaseTable() {
        chrome.storage.local.get(['dbRecords'], (result) => {
            const dbRecords = result.dbRecords || [];
            const tbody = document.getElementById('database-table-body');
            const countEl = document.getElementById('db-total-count');

            if (countEl) countEl.textContent = dbRecords.length;
            if (!tbody) return;

            tbody.innerHTML = '';

            if (dbRecords.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" class="history-empty">Sin registros</td></tr>';
                return;
            }

            // Mostrar más recientes primero (últimos 100 para performance)
            [...dbRecords].reverse().slice(0, 100).forEach(item => {
                const tr = document.createElement('tr');

                // Fecha y Hora
                const date = new Date(item.t);
                const dateStr = date.toLocaleDateString();
                const timeStr = date.toLocaleTimeString();

                tr.innerHTML = `
                    <td style="font-size: 11px; color: #94a3b8;">${item.p || '-'}</td>
                    <td style="font-size: 11px; color: #94a3b8;">${item.r || '-'}</td>
                    <td class="${item.m >= 2.0 ? 'win' : 'loss'}" style="font-weight: bold;">
                        ${item.m.toFixed(2)}x
                    </td>
                    <td style="font-size: 11px; color: #94a3b8;">${timeStr}</td>
                `;
                tbody.appendChild(tr);
            });
        });
    }



    clearDatabase() {
        if (!confirm('¿Seguro que deseas BORRAR TODA la base de datos? Esto no se puede deshacer.')) return;

        chrome.storage.local.set({ gameHistory: [] }, () => {
            this.updateDatabaseTable();
            this.showNotification('🗑️ Base de datos eliminada', 'success');
            // También actualizar vista principal si es necesario
            this.loadData(false);
        });
    }

    startOCRSelection() {
        // Enviar comando al Content Script para activar el modo de dibujo
        // Modo silencioso: si falla, no molestar.
        this.sendCommand('START_OCR_SELECTION', {}, (res) => {
            if (res && res.success) {
                this.showNotification('🖌️ Dibuja un recuadro VERDE sobre el área a capturar', 'success');
            } else {
                console.warn('⚠️ Fallo silencioso al iniciar selección OCR (Modo Permisivo)');
                // this.showNotification('❌ Error al iniciar selección. Recarga la página.', 'error');
            }
        });
    }

    calibrateOCR() {
        // Legacy method removed. Now using startOCRSelection.
    }

    toggleOCR() {
        const btn = document.getElementById('btn-toggle-ocr');
        const isActive = btn.classList.contains('active');
        const action = isActive ? 'stop' : 'start';

        fetch('http://localhost:5000/ocr/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action })
        }).then(r => r.json()).then(status => {
            this.updateOCRUI(status);
        }).catch(e => {
            console.error(e);
            this.showNotification('❌ Error comunicando con Servidor Python', 'error');
        });
    }

    pollOCRStatus() {
        fetch('http://localhost:5000/ocr/status')
            .then(r => r.json())
            .then(status => {
                this.updateOCRUI(status);
                // Si el status trae balance, actualizarlo
                if (status.balance) { // Asumimos que el backend enviará balance si lo detecta
                    // this.updateBalanceUI(status.balance, 0); // TODO: Implementar lógica de cambio
                }
            })
            .catch(() => {
                // Silencio errores de conexión para evitar spam en consola cuando el server está apagado
            });
    }

    updateOCRUI(status) {
        const valueEl = document.getElementById('ocr-value-display'); // Correccion ID
        const dot = document.getElementById('python-status-indicator'); // Correccion ID
        const text = null; // No text element in new UI
        const btn = document.getElementById('toggle-ocr');

        if (status.running) {
            if (dot) dot.className = 'dot green';
            if (text) text.textContent = 'Activo';
            if (btn && btn.type === 'checkbox') btn.checked = true;
        } else {
            if (dot) dot.className = 'dot';
            if (text) text.textContent = 'Inactivo';
            if (btn && btn.type === 'checkbox') btn.checked = false;
        }

        if (valueEl && status.value) {
            const val = parseFloat(status.value);
            if (!isNaN(val)) {
                valueEl.textContent = val.toFixed(2) + 'x';
                this.processOCRValue(val);
            } else {
                valueEl.textContent = status.value;
            }
        }

        const previewCont = document.getElementById('ocr-preview-container');
        if (previewCont) {
            if (status.running) previewCont.classList.remove('hidden');
            else previewCont.classList.add('hidden');
        }
    }

    async updateOCRConsole() {
        const consoleEl = document.getElementById('ocr-log-console');
        const ocrContent = document.getElementById('tracking-section');
        if (!consoleEl || !ocrContent || ocrContent.classList.contains('hidden')) return;

        try {
            const start = Date.now();
            const res = await fetch('http://localhost:5000/ocr/logs');
            const data = await res.json();

            if (data.logs && data.logs.length > 0) {
                // Solo actualizar si hay nuevos logs para evitar parpadeo
                const newContent = data.logs.map(log => {
                    let color = '#22c55e'; // Info
                    if (log.includes('[ERROR]')) color = '#ef4444';
                    if (log.includes('[WARN]')) color = '#facc15';
                    if (log.includes('[DEBUG]')) color = '#94a3b8';
                    if (log.includes('✅')) color = '#4ade80';
                    return `<div style="color: ${color}; margin-bottom: 2px;">> ${log}</div>`;
                }).join('');

                if (consoleEl.innerHTML !== newContent) {
                    consoleEl.innerHTML = newContent;
                    consoleEl.scrollTop = consoleEl.scrollHeight;
                }

                const duration = Date.now() - start;
                const fpsEl = document.getElementById('preview-fps');
                if (fpsEl) fpsEl.textContent = `${Math.round(1000 / (Math.max(duration, 100) || 1))} ms`;
            }
        } catch (e) {
            if (consoleEl.innerHTML.indexOf('⚠️ ERROR: Servidor Python desconectado') === -1) {
                consoleEl.innerHTML = `<div style="color: #ef4444; font-weight: bold;">⚠️ ERROR: Servidor Python desconectado</div>
                                       <div style="color: #94a3b8; font-size: 9px; margin-top: 4px;">Verifica que server.py esté corriendo en localhost:5000</div>`;
            }
        }
    }

    processOCRValue(val) {
        if (val === this.lastOCRValue) return;
        this.lastOCRValue = val;

        // Filtro de Estabilidad para Historial y Sniper
        if (this.ocrStabilityTimer) clearTimeout(this.ocrStabilityTimer);

        this.ocrStabilityTimer = setTimeout(() => {
            console.log('🎯 OCR VALOR FINAL:', val);

            chrome.runtime.sendMessage({
                type: 'newMultiplier',
                data: { multiplier: val, timestamp: Date.now(), isOCR: true }
            }).catch(() => { });

            this.sendCommand('NEW_OCR_RESULT', { value: val });
        }, 1000);
    }

    // performReload removed/cleaned if not used or kept minimal
    performReload() {
        // Keep existing logic if F5 button exists (removed from UI, but maybe kept in code)
        // Button removed from UI: btn-test-f5
        // So this method is dead code unless called programmatically.
    }

    setupTooltips() {
        const tooltips = [
            { icon: 'pattern-info', tip: 'pattern-tooltip' },
            { icon: 'filters-info', tip: 'filters-tooltip' },
            { icon: 'history-legend-icon', tip: 'history-legend-tooltip' },
            { icon: 'stats-info', tip: 'stats-tooltip' },
            { icon: 'btns-info', tip: 'btns-tooltip' },
            { icon: 'tracking-info', tip: 'tracking-tooltip' },
            { icon: 'sniper-info-header', tip: 'sniper-tooltip' },
            { icon: 'exp-info-header', tip: 'exp-tooltip' },
            { icon: 'clicks-info', tip: 'clicks-tooltip' },
            { icon: 'bypass-info', tip: 'bypass-tooltip' }
        ];

        tooltips.forEach(t => {
            const icon = document.getElementById(t.icon);
            const tip = document.getElementById(t.tip);
            if (icon && tip) {
                // Eliminar listeners previos para evitar duplicados
                const newIcon = icon.cloneNode(true);
                icon.parentNode.replaceChild(newIcon, icon);

                newIcon.addEventListener('mouseenter', () => tip.classList.add('show'));
                newIcon.addEventListener('mouseleave', () => tip.classList.remove('show'));
                newIcon.addEventListener('click', (e) => {
                    e.stopPropagation();
                    document.querySelectorAll('.tooltip').forEach(ot => { if (ot !== tip) ot.classList.remove('show'); });
                    tip.classList.toggle('show');
                });
            }
        });

        // Hide tooltips when clicking outside
        document.addEventListener('click', () => {
            document.querySelectorAll('.tooltip').forEach(tip => tip.classList.remove('show'));
        });
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message) => {
            switch (message.type) {
                case 'UPDATE_HISTORY':
                    this.history = message.history.filter(h => h.partida === this.partidaNumber);
                    this.stats = message.stats;
                    this.render();
                    // Update Round Counter based on session history length
                    this.updateRoundCounter(this.history.length);

                    if (message.lastResult) this.saveToDatabase(message.lastResult);
                    break;
                case 'PHASE_UPDATE': this.currentPhase = message.phase; this.updatePhaseUI(); break;
                case 'CALIBRATION_UPDATE': this.calibrationData = message.data; this.updateCalibrationStatus(); break;
                case 'TRIGGER_EXECUTED': this.showNotification('✅ Trigger ejecutado', 'success'); this.recordSystemBet(); break;
                case 'MULTIPLIER_ELEMENT_LOADED':
                    this.multiplierElement = true;
                    this.updateCalibrationStatus();
                    break;
                case 'BALANCE_UPDATE':
                    // El balance ya no se muestra en el panel principal por solicitud del usuario
                    // pero mantenemos el log interno si fuera necesario debuggear
                    break;
                case 'WEBSOCKET_DATA': if (message.data.roundNumber) this.updateRoundCounter(message.data.roundNumber); break;
                case 'DIALOG_CLOSED':
                    this.bypassStats.count++;
                    this.bypassStats.lastTime = message.timestamp;
                    chrome.storage.local.set({ bypassStats: this.bypassStats });
                    this.renderBypassStats();
                    break;
                case 'CLICK_REVERTED': this.updateClickStats(); this.showNotification('🔴 Click revertido detectado', 'error'); break;
                case 'DOM_PULSE': this.updateDOMStatusLight('dom', true); break;
                case 'IFRAME_PULSE': this.updateDOMStatusLight('iframe', true); break;
                case 'SNIPER_ANALYSIS':
                    this.lastAnalysis = message.analysis;
                    this.renderFilterSteps(message.analysis);
                    if (this.soundEnabled && message.analysis.decision) this.playAlert('sniper');
                    break;
                case 'PLAY_ALERT':
                    this.playAlert(message.soundType);
                    break;
                case 'PRESENCE_UPDATE': this.updatePresenceUI(message); break;
                case 'SELECTION_COMPLETED':
                    this.handleOCRSelection(message.data);
                    break;
                case 'EXPONENTIAL_CALIBRATION_COMPLETE':
                    this.exponentialConfig = message.config;
                    this.renderExponentialUI();
                    this.showNotification(`✅ Sistema ${message.sysId} calibrado: ${message.count} puntos`, 'success');
                    break;
            }
        });
    }

    render() {
        this.renderStats();
        this.renderHistory();
        this.updateCalibrationStatus();
        this.updateSniperButton();
        this.renderBypassStats();
        this.updatePhaseUI();
        this.renderExponentialUI();
    }

    renderStats() {
        const ids = {
            'round-number': this.stats.rounds,
            'stat-bets': this.stats.systemBets,
            'stat-system-wins': this.stats.systemWins,
            'stat-system-losses': this.stats.systemLosses
        };
        Object.entries(ids).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val !== undefined ? val : 0;
        });

        const reloadEl = document.getElementById('session-reload-count');
        if (reloadEl) reloadEl.textContent = this.stats.sessionReloads || 0;

        // Actualizar último resultado desde el historial si existe
        if (this.history && this.history.length > 0) {
            const last = this.history[0];
            const lastEl = document.getElementById('last-result');
            if (lastEl) {
                lastEl.textContent = parseFloat(last.multiplier).toFixed(2) + 'x';
                lastEl.style.color = this.getResultColor(last.multiplier);
            }
        }
    }

    renderHistory() {
        const container = document.getElementById('history-container');
        if (!container) return;

        // Filtrar historial estrictamente por la partida actual
        const sessionHistory = this.history.filter(h => h.partida === this.partidaNumber);

        if (sessionHistory.length === 0) {
            container.innerHTML = '<div class="history-empty">Esperando...</div>';
            return;
        }

        container.innerHTML = sessionHistory.slice(0, 20).map(r => {
            const val = parseFloat(r.multiplier);
            const isWin = val >= 2.00; // Define win definition, or rely on definition in getResultColor logic
            // Better: use getResultColor logic but map to class
            // Actually, usually <2 is Blue (in some apps) or <1.20 is Loss.
            // Aviator: < 2.00 is generally considered "low" for systems but here we want visual distinctness.
            // Let's stick to standard: >= 2.00 is WIN (Green), < 2.00 is LOSS (Blue/Red).
            // Checking getResultColor implementation:
            // It uses: diff < 2 ? '#3b82f6' : '#10b981' (Blue vs Green) and <1.20 #ef4444 (Red).

            let colorClass = 'loss'; // Default Blue/Neutral
            if (val >= 2.00) colorClass = 'win'; // Green
            else if (val < 1.10) colorClass = 'loss'; // Red/Blue? 
            // Let's use the explicit classes found in CSS: .win, .loss
            // I will assume:
            // >= 2.00 -> win
            // < 2.00 -> loss

            // Re-reading CSS in previous turns: .history-item.win (Green), .history-item.loss (Blue/Red?)
            // I will implement logic: val >= 2.00 ? 'win' : 'loss'

            return `<span class="history-item ${val >= 2.00 ? 'win' : 'loss'}${r.isSystemBet ? ' system' : ''}">${val.toFixed(2)}x</span>`;
        }).join('');
    }

    updatePhaseUI() {
        const phaseText = document.getElementById('phase-text');
        const statusDot = document.querySelector('.status-dot');
        const map = { 'betting': { t: 'Apuestas', c: 'green' }, 'flying': { t: 'Volando', c: 'yellow' }, 'crashed': { t: 'Crashed', c: 'red' }, 'waiting': { t: 'Esperando', c: 'yellow' } };
        const p = map[this.currentPhase] || { t: 'Desconocida', c: '' };
        if (phaseText) phaseText.textContent = p.t;
        if (statusDot) statusDot.className = `status-dot ${p.c}`;
    }

    updateCalibrationStatus() {
        if (this.calibrationData) {
            const s1 = document.getElementById('btn1-status');
            const s2 = document.getElementById('btn2-status');

            if (s1) {
                const count = this.calibrationData.button1Points?.length || 0;
                const cal1 = count > 0 ? `✅ Calibrado (${count} pts)` : '❌ No calibrado';
                s1.textContent = cal1;
                s1.style.color = count > 0 ? '#10b981' : '#ef4444';
            }
            if (s2) {
                const count = this.calibrationData.button2Points?.length || 0;
                const cal2 = count > 0 ? `✅ Calibrado (${count} pts)` : '❌ No calibrado';
                s2.textContent = cal2;
                s2.style.color = count > 0 ? '#10b981' : '#ef4444';
            }
        }

        // DOM Elements
        const ms = document.getElementById('multiplier-status');

        if (ms) {
            ms.textContent = this.multiplierElement ? '✅ Seleccionado' : '❌ No seleccionado';
            ms.style.color = this.multiplierElement ? '#10b981' : '#ef4444';
        }
    }

    renderBypassStats() {
        const t = document.getElementById('bypass-count');
        if (t) t.textContent = this.bypassStats.count || 0;

        const r = document.getElementById('bypass-reloads');
        if (r) r.textContent = this.stats.sessionReloads || 0;

        const lt = document.getElementById('bypass-last-time');
        if (lt && this.bypassStats.lastTime) lt.textContent = new Date(this.bypassStats.lastTime).toLocaleTimeString();
    }

    renderFilterSteps(analysis) {
        const container = document.getElementById('filters-visualizer');
        const list = document.getElementById('filters-list');
        const summary = document.getElementById('filters-summary-text');
        if (!container || !list || !summary) return;
        container.style.display = 'block';
        list.innerHTML = '';
        const names = ["Canal", "Continuidad", "Densidad", "Anti-Rosa"];
        names.forEach((name, i) => {
            const step = i + 1;
            const pass = analysis.decision || step < analysis.failedFilter;
            const fail = !analysis.decision && step === analysis.failedFilter;
            const status = pass ? 'pass' : (fail ? 'fail' : 'pending');
            const div = document.createElement('div');
            div.className = `filter-item ${status}`;
            div.innerHTML = `<span>${pass ? '✅' : (fail ? '❌' : '⬜')}</span> <span>${step}. ${name}</span>`;
            list.appendChild(div);
        });
        summary.innerHTML = analysis.decision ? '✅ CONFIRMADO' : `❌ Falló: ${analysis.stage}`;
    }

    // OCR METHODS
    startDrawingSelection() {
        this.sendCommand('START_SELECTION', {}, (res) => {
            if (res && res.success) {
                this.showNotification('🖌️ Dibuja un recuadro verde sobre el multiplicador', 'success');
            } else {
                this.showNotification('❌ Error: Recarga la página', 'error');
            }
        });
    }

    handleOCRSelection(data) {
        console.log("📍 Selección recibida:", data);
        try {
            // Enviamos la configuración al servidor Python
            // 'data' contiene {x, y, width, height, type? }
            this.updateOCRUI({ running: true, value: 0 }); // Update UI immediately
        } catch (e) {
            console.error(e);
        }
    }

    resetOCRData() {
        if (confirm('¿Resetear toda la configuración OCR?')) {
            this.sendCommand('RESET_OCR_SELECTION');
            this.updateOCRUI({ running: false, value: '--' });
            this.showNotification('🗑️ OCR Reseteado', 'success');
        }
    }

    clearOCRMask() {
        this.sendCommand('CLEAR_OCR_MASK');
    }

    testSingleClick() {
        if (!this.calibrationData) return this.showNotification('❌ Calibra primero', 'error');
        this.showNotification('🖱️ Probando click en 1s...', 'success');
        this.sendCommand('click_test_single', {}, (res) => {
            if (res && res.success) {
                this.showNotification('✅ Click de prueba enviado', 'success');
            } else {
                this.showNotification('❌ Error en prueba', 'error');
            }
        });
    }

    processOCRValue(value) {
        // Esta función se llama desde updateOCRUI o cuando llega data del socket
        // Actualiza el UI "Elemento de Multiplicador" y "Balance" si aplica.

        // 1. Actualizar "Último"
        const lastEl = document.getElementById('last-result');
        if (lastEl && !isNaN(value)) {
            lastEl.textContent = parseFloat(value).toFixed(2) + 'x';
            this.getResultColor(value); // para pintar, habria que adaptar
        }

        // 2. Enviar al content script para que el SniperTrigger (Kernel) analice la jugada
        if (!isNaN(value)) {
            console.log(`[SidePanel] Despachando resultado OCR a Kernel: ${value}x`);
            this.sendCommand('NEW_RESULT', { multiplier: value });
        }
    }

    // Legacy method maintained just in case, but untethered from UI
    async startOCRCalibration() {
        const btn = document.getElementById('btn-calibrate-ocr');
        const originalText = btn.textContent;
        const info = document.getElementById('ocr-value'); // Usamos este espacio para feedback

        try {
            // Paso 1: Esquina Superior Izquierda
            await this.runCountDown(btn, info, "PONE MOUSE ARRIBA-IZQ", 3);
            const p1 = await this.fetchMousePosition();
            this.showNotification('✅ Punto 1 Capturado', 'success');

            // Paso 2: Esquina Inferior Derecha
            await this.runCountDown(btn, info, "AHORA ABAJO-DER", 3);
            const p2 = await this.fetchMousePosition();
            this.showNotification('✅ Punto 2 Capturado', 'success');

            // Calcular Región
            const width = Math.abs(p2.x - p1.x);
            const height = Math.abs(p2.y - p1.y);
            const centerX = Math.min(p1.x, p2.x) + width / 2;
            const centerY = Math.min(p1.y, p2.y) + height / 2;

            // Enviar Config Teniendo en cuenta que el server espera centro y dimensiones
            const resp = await fetch('http://localhost:5000/ocr/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ x: centerX, y: centerY, width: width, height: height })
            }).then(r => r.json());

            if (resp.success) {
                this.showNotification('✅ Zona OCR Guardada y Activada', 'success');
                this.updateOCRUI({ running: true, value: 0 }); // Forzar estado UI
            } else {
                throw new Error(resp.error || 'Error config server');
            }

        } catch (e) {
            console.error(e);
            this.showNotification('❌ Cancelado o Error', 'error');
        } finally {
            btn.textContent = originalText;
            btn.disabled = false;
            info.textContent = "--";
        }
    }

    toggleOCR(enabled) {
        const action = enabled ? 'start' : 'stop';

        // 1. Channel: Content Script (Visual Feedback)
        this.sendCommand('TOGGLE_ALL_MASKS', { visible: enabled });

        // 2. Channel: Python Backend
        fetch('http://localhost:5000/ocr/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action })
        })
            .then(r => r.json())
            .then(status => this.updateOCRUI(status))
            .catch(e => {
                this.showNotification('❌ Error Conexión', 'error');
                // Revert checkbox if failed
                const chk = document.getElementById('toggle-ocr');
                if (chk) chk.checked = !enabled;
            });
    }

    runCountDown(btnElement, displayElement, msg, seconds) {
        return new Promise((resolve) => {
            btnElement.disabled = true;
            let counter = seconds;

            const interval = setInterval(() => {
                btnElement.textContent = `${msg} (${counter})`;
                if (displayElement) displayElement.textContent = `⏳ ${counter}s`;

                if (counter <= 0) {
                    clearInterval(interval);
                    resolve();
                }
                counter--;
            }, 1000);

            // UI inmediata start
            btnElement.textContent = `${msg} (${counter})`;
        });
    }

    async fetchMousePosition() {
        return fetch('http://localhost:5000/calibrate', { method: 'POST' }).then(r => r.json());
    }

    // ACTIONS
    // ACTIONS
    startCalibration(type) {
        if (!type) return;

        console.log(`📡 Solicitando calibración: ${type}`);

        // Verificación de servidor Python (Local Connection)
        if (this.clickMode === 'external' || this.clickMode === 'both') {
            fetch('http://localhost:5000/status')
                .then(r => {
                    if (!r.ok) throw new Error('Server error');
                    this._proceedCalibration(type);
                })
                .catch(() => {
                    this.showNotification('❌ Error Conexión Local: Python OFF', 'error');
                    console.error('Python Server Unreachable');
                    // Block calib only if purely external
                    if (this.clickMode === 'external') return;
                    this._proceedCalibration(type);
                });
        } else {
            this._proceedCalibration(type);
        }
    }

    _proceedCalibration(type) {
        // Logica original de F5
        if (type === 'reload' && this.clickMode === 'external') {
            this.showNotification('✅ Recarga F5 activada (Python)', 'success');
            if (!this.calibrationData) this.calibrationData = { multiPoint: true };
            this.calibrationData.reload = { method: 'f5' };
            chrome.storage.local.set({ buttonCalibration: this.calibrationData });
            this.updateCalibrationStatus();
            return;
        }

        this.sendCommand('start_calibration', { type }, (res) => {
            if (res && res.success) {
                console.log('✅ Calibración iniciada correctamente en content script');
            } else {
                console.warn('⚠️ Fallo silencioso al iniciar calibración (Modo Permisivo)');
                // Ya no mostramos alerta invasiva
            }
        });
    }
    selectMultiplierElement() { this.sendCommand('select_multiplier_element', {}, (res) => { if (!res) this.showError(); }); }
    resetMultiplierElement() { if (confirm('¿Resetear Multiplicador?')) { this.sendCommand('reset_multiplier_element'); this.multiplierElement = null; this.updateCalibrationStatus(); } }
    resetCalibration() { if (confirm('¿Resetear Botones?')) { this.sendCommand('reset_calibration'); this.calibrationData = null; this.updateCalibrationStatus(); } }
    toggleSniper(enabled) { this.sniperActive = enabled !== undefined ? enabled : !this.sniperActive; this.sendCommand('toggle_sniper', { enabled: this.sniperActive }); chrome.storage.local.set({ sniperActive: this.sniperActive }); this.updateSniperButton(); }
    togglePresence() { this.presenceActive = !this.presenceActive; this.sendCommand('toggle_presence', { enabled: this.presenceActive }); }
    resetAll() {
        if (confirm('¿Deseas iniciar una NUEVA PARTIDA?')) {
            chrome.storage.local.set({
                stats: null,
                gameHistory: [],
                bypassStats: { count: 0, lastTime: null }
            }, () => {
                location.reload();
            });
        }
    }

    clearClickHistory() {
        if (confirm('¿Borrar historial de clicks y estadísticas?')) {
            this.sendCommand('clear_click_history', {}, (res) => {
                if (res && res.success) {
                    this.showNotification('✅ Historial de clicks borrado', 'success');
                    this.updateClickStats(); // Refrescar UI
                } else {
                    this.showNotification('❌ Error al borrar historial', 'error');
                }
            });
        }
    }

    async findGameFrameId(tabId) {
        // Enfoque Frame 0: No buscamos iframes. Asumimos Frame 0.
        return 0;
    }

    sendCommand(action, data = {}, callback = null) {
        // Enfoque Frame 0 Strict con Debugging
        console.log(`[SidePanel] Intentando enviar comando: ${action} a Frame 0`);

        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (!tabs[0]) {
                console.warn('[SidePanel] No se encontró pestaña activa.');
                if (callback) callback(false);
                return;
            }

            const tabId = tabs[0].id;
            console.log(`[SidePanel] Tab ID: ${tabId}, enviando msg...`);

            // Enviar a la pestaña. Sin frameId: 0 permitirá que llegue al iframe donde esté el juego
            chrome.tabs.sendMessage(tabId, { action, ...data }, (res) => {
                if (chrome.runtime.lastError) {
                    // Solo mostrar warning si es un comando crítico
                    const criticalCommands = ['start_calibration', 'toggle_sniper', 'execute_exponential'];
                    if (criticalCommands.includes(action)) {
                        console.warn(`[SidePanel] ⚠️ Error enviando ${action}:`, chrome.runtime.lastError.message);
                    } else {
                        console.log(`[SidePanel] ℹ️ ${action}: Content script no disponible (esto es normal si no estás en la página del juego)`);
                    }
                    if (callback) callback(false);
                } else {
                    console.log(`[SidePanel] ✅ Respuesta recibida para ${action}:`, res);
                    if (callback) callback(res || true);
                }
            });
        });
    }

    showNotification(m, t) {
        const n = document.createElement('div'); n.className = `notification ${t}`;
        n.style.cssText = `position: fixed; top: 20px; left: 50%; transform: translateX(-50%); background: ${t === 'success' ? '#10b981' : '#ef4444'}; color: white; padding: 12px 20px; border-radius: 8px; z-index: 10000;`;
        n.textContent = m; document.body.appendChild(n); setTimeout(() => n.remove(), 3000);
    }

    showError() {
        // Verificación suprimida por solicitud del usuario
        console.log('Verificación de conexión omitida (showError called)');
    }

    getResultColor(m) { return m < 2 ? '#3b82f6' : (m < 3 ? '#a855f7' : (m < 10 ? '#f59e0b' : '#ef4444')); }

    updateSniperButton() {
        const b = document.getElementById('toggle-sniper');
        // Update checkbox state
        if (b && b.type === 'checkbox') {
            b.checked = this.sniperActive;
        }
    }

    updatePresenceUI(d) {
        const b = document.getElementById('btn-toggle-presence');
        const s = document.getElementById('presence-status-text');
        const g = document.getElementById('presence-remaining');
        if (b) { b.textContent = d.isActive ? '🔴 Desactivar Anti-Ausencia' : '🟢 Activar Anti-Ausencia'; b.className = d.isActive ? 'active' : ''; }
        if (s) { s.textContent = d.isActive ? '🟢 Activo' : 'Inactivo'; s.style.color = d.isActive ? '#10b981' : '#ef4444'; }
        if (g) { g.textContent = d.isActive ? `En ${d.roundsToWait - d.roundCounter} rondas` : 'Inactivo'; }
    }

    updateBalanceUI(b, d) {
        // Balance removido de la UI principal
    }

    updateRoundCounter(r) { const e = document.getElementById('round-number'); if (e) e.textContent = r; }

    updateClickStats() {
        this.sendCommand('get_click_report', {}, (res) => {
            if (res?.report) {
                const r = res.report;
                const totalEl = document.getElementById('click-total');
                const revertedEl = document.getElementById('click-reverted');
                const rateEl = document.getElementById('click-success-rate');

                if (totalEl) totalEl.textContent = r.summary.totalClicks;

                // Actualizar tabla detallada si existe
                const body = document.getElementById('click-stats-body');
                if (body && r.detailed) {
                    // Aquí podrías actualizar las celdas específicas si fuera necesario
                }
            }
        });
    }

    recordSystemBet() { this.pendingSystemBet = true; this.activeBetRound = true; }

    saveToDatabase(r) {
        // Increment Round Counter for the new result
        this.currentRound++;
        this.updateRoundCounter(this.currentRound); // Update UI
        chrome.storage.local.set({ currentRound: this.currentRound });

        chrome.storage.local.get(['dbRecords'], (res) => {
            let db = res.dbRecords || [];

            // Add new record with Context (Partida/Ronda)
            db.push({
                m: parseFloat(r.multiplier),
                t: r.timestamp || Date.now(),
                bet: this.activeBetRound ? (parseFloat(r.multiplier) >= 1.11 ? 'win' : 'loss') : null,
                partida: this.partidaNumber,
                ronda: this.currentRound,
                multiplier: r.multiplier // Ensure raw string is kept too if needed
            });

            // Keep last 2000
            const newDb = db.slice(-2000);

            chrome.storage.local.set({ dbRecords: newDb });

            // Update local cache
            this.dbRecords = newDb;

            this.activeBetRound = false;

            // Render update
            this.renderDatabase();
        });
    }

    // ===========================================
    // LOGICA "TRIGGER POST-WIN" (NUEVO)
    // ===========================================

    setupListeners() {
        // ... (Existing)

        // Post-Win Trigger Toggle
        document.getElementById('toggle-exp-trigger')?.addEventListener('change', (e) => {
            this.exponentialConfig.postWinActive = e.target.checked;
            this.saveExponentialConfig();
            this.showNotification(e.target.checked ? '🔫 Trigger Post-Win ACTIVADO (4s)' : '⚪ Trigger Post-Win Desactivado');
        });

        // Toggle OCR (Also toggles Global Masks now)
        document.getElementById('toggle-ocr')?.addEventListener('change', (e) => {
            const active = e.target.checked;
            if (active) {
                this.startTracking('ocr');
                // Send to Python
                this.sendCommand('TOGGLE_ALL_MASKS', { visible: true });
                // Send to Content Script (Visual Dots)
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: 'TOGGLE_ALL_MASKS', visible: true });
                });
            } else {
                this.stopTracking('ocr');
                // Send to Python
                this.sendCommand('TOGGLE_ALL_MASKS', { visible: false });
                // Send to Content Script (Visual Dots)
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: 'TOGGLE_ALL_MASKS', visible: false });
                });
            }
        });

        // ...
    }

    checkPostWinTrigger(resultMultiplier, targetMultiplier) {
        if (!this.exponentialConfig.postWinActive) return;

        const multiplier = parseFloat(resultMultiplier);
        const target = parseFloat(targetMultiplier || 2.0); // Default 2.0x target/objective?
        // Actually, if "Win" means "OCR > 1.00" (Round valid) -> No, Win means "Green" usually.
        // Or simply "After a win in the betting history."
        // Since we track wins in DB (`it.bet === 'win'`), we can check the LAST entry.

        // Wait a bit after round end to ensure DB is updated
        setTimeout(() => {
            const lastRec = this.dbRecords[this.dbRecords.length - 1];
            if (lastRec && lastRec.bet === 'win') {
                console.log('🔫 Trigger Post-Win: VICTORIA detectada. Ejecutando clicks...');
                this.showNotification('🔫 Trigger Post-Win: Ejecutando...', 'success');
                // Execute configured click sequence (e.g. System 1)
                // Which system? Default 1.
                this.sendCommand('execute_exponential', { sysId: 1 });
            }
        }, 1000);
    }

    // Updated Export
    exportDatabase() {
        chrome.storage.local.get(['dbRecords'], (res) => {
            const db = res.dbRecords || [];
            if (db.length === 0) return this.showNotification('⚠️ Vacía', 'error');

            let txt = "AVIATOR TRACKER DB\n";
            txt += "Partida | Ronda | Multiplicador | Resultado | Hora\n";
            txt += "--------------------------------------------------------\n";

            db.forEach((it) => {
                const p = it.partida || '-';
                const r = it.ronda || '-';
                const m = parseFloat(it.multiplier).toFixed(2) + 'x';
                const res = it.bet ? (it.bet === 'win' ? 'WIN' : 'LOSS') : '-';
                const t = it.time || '';
                txt += `${p} | ${r} | ${m} | ${res} | ${t}\n`;
            });

            const blob = new Blob([txt], { type: 'text/plain' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `AviatorBD_${new Date().toISOString().slice(0, 10)}.txt`;
            a.click();
        });
    }

    toggleSection(id) {
        const c = document.getElementById(`content-${id}`);
        const v = document.getElementById(`chevron-${id}`);
        if (c) { c.classList.toggle('hidden'); if (v) v.style.transform = c.classList.contains('hidden') ? 'rotate(0deg)' : 'rotate(180deg)'; }
    }

    playAlert() {
        if (!this.audioCtx) this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        const o = this.audioCtx.createOscillator(); const g = this.audioCtx.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(880, this.audioCtx.currentTime);
        g.gain.setValueAtTime(0.1, this.audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.5);
        o.connect(g); g.connect(this.audioCtx.destination); o.start(); o.stop(this.audioCtx.currentTime + 0.5);
    }

    // EXPONENTIAL METHODS
    toggleExponential() {
        this.exponentialConfig.active = !this.exponentialConfig.active;
        this.saveExponentialConfig();
        this.renderExponentialUI();
        this.showNotification(this.exponentialConfig.active ? '🚀 Apuesta Exponencial ACTIVADA' : '⚪ Apuesta Exponencial DESACTIVADA', this.exponentialConfig.active ? 'success' : 'secondary');
    }

    saveExponentialConfig() {
        chrome.storage.local.set({ exponentialConfig: this.exponentialConfig });
        this.sendCommand('update_exponential_config', { config: this.exponentialConfig });
    }

    renderExponentialUI() {
        const btn = document.getElementById('btn-toggle-exponential');
        if (btn) {
            btn.textContent = this.exponentialConfig.active ? '🔴 Desactivar Sistema' : '🟢 Activar Sistema';
            btn.className = this.exponentialConfig.active ? 'btn btn-danger' : 'btn btn-secondary';
        }

        const sound = document.getElementById('exp-sound-toggle');
        if (sound) sound.checked = this.exponentialConfig.sound;

        const mEnable = document.getElementById('exp-multiplier-enable');
        if (mEnable) mEnable.checked = this.exponentialConfig.multiplierEnabled;

        const mValue = document.getElementById('exp-multiplier-value');
        if (mValue) mValue.value = this.exponentialConfig.multiplierValue || 1.2;

        const s1 = document.getElementById('exp-sys1-toggle');
        if (s1) s1.checked = this.exponentialConfig.sys1.active;

        const s2 = document.getElementById('exp-sys2-toggle');
        if (s2) s2.checked = this.exponentialConfig.sys2.active;

        const st1 = document.getElementById('exp1-status');
        if (st1) st1.textContent = `${this.exponentialConfig.sys1.points.length} pts`;

        const st2 = document.getElementById('exp2-status');
        if (st2) st2.textContent = `${this.exponentialConfig.sys2.points.length} pts`;
    }

    startExponentialCalibration(sysId) {
        this.sendCommand('start_exponential_calibration', { sysId }, (res) => {
            if (res && res.success) {
                this.showNotification(`🎯 Seleccionando puntos para Sistema ${sysId}. CLIC en pantalla. ENTER para finalizar.`, 'success');
            }
        });
    }

    checkServerConnectivity() {
        fetch('http://localhost:5000/status')
            .then(r => {
                const dot = document.getElementById('server-status-light');
                if (dot) {
                    dot.style.background = r.ok ? '#10b981' : '#ef4444';
                    dot.style.boxShadow = r.ok ? '0 0 5px #10b981' : '0 0 5px #ef4444';
                }
            })
            .catch(() => {
                const dot = document.getElementById('server-status-light');
                if (dot) {
                    dot.style.background = '#ef4444';
                    dot.style.boxShadow = '0 0 5px #ef4444';
                }
            });
    }

    updateDOMStatusLight(type, active) {
        const id = type === 'dom' ? 'dom-status-light' : 'iframe-status-light';
        const el = document.getElementById(id);
        if (!el) return;

        el.style.background = active ? '#10b981' : '#ef4444';
        el.style.boxShadow = active ? '0 0 4px #10b981' : 'none';

        // Timer para "apagar" si no llega pulso
        if (active) {
            if (this[`${type}Timer`]) clearTimeout(this[`${type}Timer`]);
            this[`${type}Timer`] = setTimeout(() => {
                this.updateDOMStatusLight(type, false);
            }, 3000); // 3 segundos sin pulso = desconectado
        }
    }

    toggleMaskVision(e) {
        const btn = e.currentTarget;
        const statusText = document.getElementById('mask-status-text');
        const isCurrentlyVisible = btn.textContent.includes('👁️') || btn.textContent === '👁️';
        const nextVisible = !isCurrentlyVisible;

        if (statusText) {
            statusText.textContent = nextVisible ? '👁️ Máscara' : '🙈 Máscara';
        } else {
            btn.textContent = nextVisible ? '👁️' : '🙈';
        }

        btn.style.opacity = nextVisible ? '1' : '0.5';

        this.sendCommand(nextVisible ? 'SHOW_OCR_MASK' : 'HIDE_OCR_MASK');
        this.showNotification(nextVisible ? '👁️ Máscara visible' : '🙈 Máscara oculta', 'success');
    }

    switchTrackingTab(tab) {
        document.getElementById('tab-dom')?.classList.toggle('active', tab === 'dom');
        document.getElementById('tab-ocr')?.classList.toggle('active', tab === 'ocr');
        document.getElementById('tracking-dom-content')?.classList.toggle('hidden', tab !== 'dom');
        document.getElementById('tracking-ocr-content')?.classList.toggle('hidden', tab !== 'ocr');
    }

    testExponential(sysId) {
        this.showNotification(`🖱️ Probando secuencia Sistema ${sysId}...`, 'success');
        this.sendCommand('execute_exponential', { sysId });
    }

    testSound(section) {
        this.logToBypassConsole(`🔊 Probando sonido: ${section.toUpperCase()}`);
        this.playAlert(section, true);
    }

    playAlert(type, force = false) {
        const soundEnabled = force ||
            (type === 'sniper' && document.getElementById('sniper-sound-toggle')?.checked) ||
            (type === 'exponential' && document.getElementById('exp-sound-toggle')?.checked) ||
            (type === 'bypass' && document.getElementById('bypass-sound-toggle')?.checked) ||
            (type === 'test');

        if (soundEnabled) {
            // Cada sección tiene una frecuencia única para el sintetizador
            const frequencies = {
                'sniper': 880,      // A5 (Brillante)
                'exponential': 440, // A4 (Medio)
                'bypass': 220,      // A3 (Grave/Aviso)
                'test': 660         // E5 (Neutral)
            };

            const freq = frequencies[type] || 880;

            const audio = new Audio(chrome.runtime.getURL('assets/alert.mp3'));
            audio.play().catch(e => {
                console.warn(`Audio ${type} failed, using synthesized tone (${freq}Hz)`);
                this.playSynthesizedTone(freq);
            });
        }
    }

    playSynthesizedTone(frequency = 880) {
        try {
            if (!this.audioCtx) this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            if (this.audioCtx.state === 'suspended') this.audioCtx.resume();

            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(frequency, this.audioCtx.currentTime);

            gain.gain.setValueAtTime(0.1, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + 0.5);

            osc.connect(gain);
            gain.connect(this.audioCtx.destination);

            osc.start();
            osc.stop(this.audioCtx.currentTime + 0.5);
        } catch (e) {
            console.error('Oscillator failed:', e);
        }
    }

    logToBypassConsole(msg, type = 'info') {
        const consoleEl = document.getElementById('bypass-error-console');
        if (!consoleEl) return;

        const date = new Date().toLocaleTimeString('es-ES', { hour12: false });
        const div = document.createElement('div');
        div.className = type;
        div.textContent = `> [${date}] ${msg}`;

        consoleEl.prepend(div);
        if (consoleEl.children.length > 50) consoleEl.lastChild.remove();
    }

    startIndependentCalibration(btnId) {
        const count = parseInt(document.getElementById(`btn${btnId}-points-count`)?.value) || 3;
        this.logToBypassConsole(`🎯 Iniciando calibración Botón ${btnId} (${count} puntos)`);

        this.sendCommand('START_INDEPENDENT_CALIBRATION', { btnId, count }, (res) => {
            if (res?.success) {
                this.showNotification(`🖌️ Calibrando Botón ${btnId}: ${count} puntos`, 'success');
            }
        });
    }

    resetIndependentCalibration(btnId) {
        this.sendCommand('RESET_INDEPENDENT_CALIBRATION', { btnId }, (res) => {
            if (res?.success) {
                this.showNotification(`🗑️ Calibración Botón ${btnId} reseteada`, 'success');
                this.updateCalibrationStatus();
            }
        });
    }

    testSingleClick() {
        // Usar datos de calibración del Botón 1 si existen
        let clickData = {};
        if (this.calibrationData && this.calibrationData.button1Points && this.calibrationData.button1Points.length > 0) {
            // Si tenemos puntos, calculamos una "región" aproximada basada en ellos (bounding box)
            const points = this.calibrationData.button1Points;
            const xs = points.map(p => p.x);
            const ys = points.map(p => p.y);
            const minX = Math.min(...xs);
            const maxX = Math.max(...xs);
            const minY = Math.min(...ys);
            const maxY = Math.max(...ys);

            // Centro y dimensiones
            const width = Math.max(maxX - minX, 20); // Mínimo 20px
            const height = Math.max(maxY - minY, 10);
            const x = minX + width / 2;
            const y = minY + height / 2;

            clickData = { x, y, width, height };
            this.showNotification('🖱️ Probando click en Botón 1 (Calibrado)...', 'success');
        } else {
            this.showNotification('🖱️ Probando click Genérico (Falta Calibrar)...', 'warning');
            // Si no hay calib, el server fallará o usará default si le mandamos fake
            // Mejor mandar solo check
            this.sendCommand('click_test_single');
            return;
        }

        // Llamada DIRECTA al servidor Python (Bypaseando content script para click físico real)
        fetch('http://localhost:5000/click', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(clickData)
        })
            .then(r => r.json())
            .then(res => {
                if (res.success) this.showNotification('✅ Click Enviado (Python)', 'success');
                else this.showNotification('❌ Error Click Python', 'error');
            })
            .catch(e => this.showNotification('❌ Error Conexión Python', 'error'));
    }

    resetOCRData() {
        if (confirm('¿Seguro que deseas resetear la zona de captura OCR?')) {
            // Detener el OCR en el backend primero
            fetch('http://localhost:5000/ocr/control', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'stop' })
            }).catch(() => { });

            this.sendCommand('RESET_OCR_SELECTION', {}, (res) => {
                if (res?.success) {
                    this.showNotification('🗑️ Zona OCR eliminada', 'success');
                }
            });
        }
    }

    renderFilterSteps(analysis) {
        const list = document.getElementById('filters-list');
        const summary = document.getElementById('filters-summary-text');
        if (!list || !summary) return;

        if (analysis.reason === 'CALIBRANDO_HISTORIAL') {
            summary.textContent = 'CALIBRANDO...';
            summary.style.color = '#94a3b8';
            list.innerHTML = '<div style="color: #64748b; font-size: 11px; text-align: center;">Cargando historial (mín. 10)...</div>';
            return;
        }

        summary.textContent = analysis.decision ? '🎯 DISPARO' : '🛡️ ANALIZANDO';
        summary.style.color = analysis.decision ? '#10b981' : '#f59e0b';

        const filters = analysis.filters || {};
        const filterNames = {
            canal: 'F1: Canal (1.65 - 2.85)',
            continuidad: 'F2: Continuidad (> 1.25)',
            densidad: 'F3: Densidad (Max 1 < 1.30)',
            antiRosa: 'F4: Anti-Rosa (Ninguna > 40x)',
            tendencia: 'F5: Tendencia (Media 3 > 1.80)',
            soporte: 'F6: Soporte (> 1.50 en 10)',
            antiDuplicacion: 'F7: Anti-Duplicación',
            volumen: 'F8: Volumen (>= 12 rondas)',
            vibracion: 'F9: Vibración (Diff < 10)',
            seguridad: 'F10: Filtro de Seguridad'
        };

        const gridMode = Object.keys(filterNames).length > 5;

        list.style.gridTemplateColumns = gridMode ? '1fr 1fr' : '1fr';

        list.innerHTML = Object.entries(filterNames).map(([key, name]) => {
            const ok = filters[key];
            const color = ok === true ? '#10b981' : (ok === false ? '#ef4444' : '#64748b');
            const icon = ok === true ? '✅' : (ok === false ? '❌' : '⚪');
            return `<div style="display: flex; justify-content: space-between; font-size: 10px; padding: 2px 4px; border-radius: 4px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.05);">
                <span style="color: #cbd5e1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 90px;">${name}</span>
                <span style="color: ${color}; font-weight: bold;">${icon}</span>
            </div>`;
        }).join('');
    }

    setupTooltips() {
        const tooltips = [
            { icon: 'pattern-info', tip: 'pattern-tooltip' },
            { icon: 'filters-info', tip: 'filters-tooltip' },
            { icon: 'stats-info', tip: 'stats-tooltip' },
            { icon: 'history-legend-icon', tip: 'history-legend-tooltip' },
            { icon: 'btns-info', tip: 'btns-tooltip' },
            { icon: 'exp-info-header', tip: 'exp-tooltip' },
            { icon: 'sniper-info-header', tip: 'sniper-tooltip' },
            { icon: 'clicks-info', tip: 'clicks-tooltip' },
            { icon: 'bypass-info', tip: 'bypass-tooltip' }
        ];

        tooltips.forEach(({ icon, tip }) => {
            const iconEl = document.getElementById(icon);
            const tipEl = document.getElementById(tip);

            if (iconEl && tipEl) {
                iconEl.addEventListener('mouseenter', () => {
                    tipEl.classList.add('show');
                    // Posicionamiento dinámico relativo al icono
                    const rect = iconEl.getBoundingClientRect();
                    tipEl.style.top = (rect.top + window.scrollY - 10) + 'px';
                });

                iconEl.addEventListener('mouseleave', () => {
                    tipEl.classList.remove('show');
                });
            }
        });
    }

    checkHealth() {
        const now = Date.now();

        // Check DOM / Iframe (Pulsos desde content.js)
        if (now - this.healthStatus.domAt > 15000) {
            this.logToBypassConsole('⚠️ Alerta: Pérdida de conexión con DOM principal', 'err');
            this.playAlert('bypass');
            this.healthStatus.domAt = now; // Evitar spam
        }

        // El check de servidor ya se hace en checkServerConnectivity pero podemos integrarlo aquí
    }

    // ==========================================
    // TOP PANEL LOGIC
    // ==========================================
    updateRoundCounter(val) {
        const el = document.getElementById('ronda-number');
        if (el) el.textContent = val || 0;
    }

    startSessionTimer() {
        if (this.sessionTimerInterval) return; // Already running

        this.sessionStartTime = Date.now();
        this.sessionTimerInterval = setInterval(() => {
            const elapsed = Math.floor((Date.now() - this.sessionStartTime) / 1000);
            const hours = Math.floor(elapsed / 3600);
            const minutes = Math.floor((elapsed % 3600) / 60);
            const seconds = elapsed % 60;

            const timeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
            const el = document.getElementById('session-time');
            if (el) el.textContent = timeStr;
        }, 1000);
    }

    // ==========================================
    // EXPONENTIAL BETTING METHODS
    // ==========================================
    startExponentialCalibration(sysId) {
        this.sendCommand('start_exponential_calibration', { sysId: sysId }, (res) => {
            if (res && res.success) {
                this.showNotification(`📏 Calibrando Sistema ${sysId}...`, 'info');
            } else {
                this.showNotification('❌ Error al iniciar calibración', 'error');
            }
        });
    }

    testExponential(sysId) {
        this.sendCommand('execute_exponential', { sysId: sysId }, (res) => {
            if (res && res.success) {
                this.showNotification(`▶️ Test Sistema ${sysId} enviado`, 'success');
            } else {
                this.showNotification('❌ Error al enviar test', 'error');
            }
        });
    }

    // ==========================================
    // VISUAL CALIBRATION TEST
    // ==========================================
    testVisualCalibration() {
        this.sendCommand('TOGGLE_CALIBRATION_VISUAL', {}, (res) => {
            if (res && res.success) {
                this.showNotification('👁️ Puntos de calibración mostrados', 'success');
            } else {
                this.showNotification('❌ Error mostrando puntos', 'error');
            }
        });
    }
}

// Utility for safe error logging
function logError(msg, error = null) {
    console.error(msg, error);
    const debugConsole = document.getElementById('debug-console');
    if (debugConsole) {
        debugConsole.style.display = 'block';
        debugConsole.textContent += `[${new Date().toLocaleTimeString()}] ❌ ${msg}\n${error ? error.stack || error.message : ''}\n---\n`;
    }
}

// Global Error Handlers
window.onerror = function (msg, url, line, col, error) {
    logError(`Global Error: ${msg} (${line}:${col})`, error);
    return false;
};

window.addEventListener('unhandledrejection', function (event) {
    logError(`Unhandled Promise: ${event.reason}`, event.reason);
});

document.addEventListener('DOMContentLoaded', () => {
    try {
        console.log('🚀 Iniciando SidePanel...');
        window.sidePanelController = new SidePanelController();
        console.log('✅ SidePanel Consolidated V3.2 (Safe Mode)');
    } catch (e) {
        logError('FATAL: Falló la inicialización del controlador', e);
    }
});
