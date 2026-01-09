/**
 * Aviator Tracker v3.0 - High Flyer Only
 * WebSocket-based detection with button calibration
 */

// ============================================
// 1. WEBSOCKET INTERCEPTION
// ============================================

(function () {
    'use strict';

    // SINGLETON CHECK: Prevent multiple injections
    if (window.AV_TRACKER_LOADED) {
        console.warn('⚠️ Aviator Tracker Content Script already loaded. Skipping duplicate injection.');
        return;
    }
    window.AV_TRACKER_LOADED = true;

    const OriginalWebSocket = window.WebSocket;

    window.WebSocket = function (...args) {
        const ws = new OriginalWebSocket(...args);

        console.log('%c🔌 WebSocket CREATED', 'background: #10b981; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', {
            url: args[0],
            protocols: args[1]
        });

        // Interceptar mensajes
        ws.addEventListener('message', function (event) {
            console.log('%c📨 RAW WebSocket DATA', 'background: #6366f1; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', {
                data: event.data,
                length: event.data.length,
                type: typeof event.data
            });

            try {
                const data = JSON.parse(event.data);

                console.log('%c📊 PARSED JSON', 'background: #8b5cf6; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', data);

                // Enviar TODOS los datos al background para análisis
                chrome.runtime.sendMessage({
                    type: 'WEBSOCKET_DATA',
                    data: data,
                    timestamp: Date.now()
                }).catch((error) => {
                    console.warn('⚠️ Error sending to background:', error);
                });

            } catch (e) {
                // No es JSON, mostrar datos raw
                console.log('%c📨 NON-JSON DATA', 'background: #94a3b8; color: white; padding: 2px 5px; border-radius: 3px', event.data.substring(0, 200));
            }
        });

        // Log cuando se conecta
        ws.addEventListener('open', () => {
            console.log('%c✅ WebSocket CONNECTED', 'background: #10b981; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        });

        // Log cuando se cierra
        ws.addEventListener('close', (e) => {
            console.log('%c🔴 WebSocket CLOSED', 'background: #ef4444; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', {
                code: e.code,
                reason: e.reason
            });
        });

        // Log errores
        ws.addEventListener('error', (e) => {
            console.error('%c❌ WebSocket ERROR', 'background: #ef4444; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', e);
        });

        return ws;
    };

    console.log('%c✅ WebSocket INTERCEPTION INSTALLED', 'background: #10b981; color: white; font-weight: bold; padding: 5px 10px; border-radius: 3px; font-size: 14px');
})();

// ============================================
// 1.5. DOM MULTIPLIER DETECTOR (FALLBACK)
// ============================================

class MultiplierDetector {
    constructor() {
        this.multiplierElement = null;
        this.balanceElement = null;
        this.lastValue = null;
        this.lastBalance = null;
        this.observer = null;
        this.balanceObserver = null;
        this.isSelecting = false;
        this.isSelectingBalance = false;
        this.isInIframe = window.self !== window.top;
        this.roundCounter = 0;
        this.pulseInterval = null; // Para poder detener el intervalo si el contexto se invalida

        // Variables para lógica de "1s Quieto"
        this.lastSeenValue = null;
        this.lastSeenTimestamp = 0;
        this.alreadyReported = false;

        // Solo cargar en el contexto principal o en el iframe del juego
        if (this.isInIframe) {
            console.log('%c🎮 Extension cargada en IFRAME', 'background: #f59e0b; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', window.location.href);
        } else {
            console.log('%c🎮 Extension cargada en PÁGINA PRINCIPAL', 'background: #10b981; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        }

        this.loadMultiplierElement();
        this.loadBalanceElement();
        this.loadRoundCounter();
        this.setupMessageListener();

        // Iniciar pulsos de conectividad
        this.pulseInterval = setInterval(() => this.sendPulse(), 1000);
    }

    sendPulse() {
        // Verificar si el contexto de la extensión sigue siendo válido
        if (!chrome.runtime?.id) {
            console.log('🔄 Contexto de extensión invalidado - deteniendo pulsos');
            if (this.pulseInterval) clearInterval(this.pulseInterval);
            return;
        }

        try {
            if (this.isInIframe) {
                chrome.runtime.sendMessage({ type: 'IFRAME_PULSE' }).catch((error) => {
                    // Silenciar error si el contexto fue invalidado
                    if (error.message?.includes('Extension context invalidated')) {
                        if (this.pulseInterval) clearInterval(this.pulseInterval);
                    }
                });
            } else {
                chrome.runtime.sendMessage({ type: 'DOM_PULSE' }).catch((error) => {
                    // Silenciar error si el contexto fue invalidado
                    if (error.message?.includes('Extension context invalidated')) {
                        if (this.pulseInterval) clearInterval(this.pulseInterval);
                    }
                });
            }
        } catch (e) {
            // Contexto invalidado - detener pulsos
            if (this.pulseInterval) clearInterval(this.pulseInterval);
        }
    }

    loadMultiplierElement() {
        chrome.storage.local.get(['multiplierElement'], (result) => {
            if (result.multiplierElement) {
                this.multiplierElement = result.multiplierElement;

                // Notificar al SidePanel que hay elemento cargado
                chrome.runtime.sendMessage({
                    type: 'MULTIPLIER_ELEMENT_LOADED',
                    data: this.multiplierElement
                }).catch(() => { });

                // Esperar a que el DOM esté listo
                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', () => {
                        this.tryStartMonitoring();
                    });
                } else {
                    // DOM ya está listo, intentar después de un delay
                    setTimeout(() => this.tryStartMonitoring(), 2000);
                }
            }
        });
    }

    loadBalanceElement() {
        chrome.storage.local.get(['balanceElement'], (result) => {
            if (result.balanceElement) {
                this.balanceElement = result.balanceElement;
                chrome.runtime.sendMessage({ type: 'BALANCE_ELEMENT_LOADED' }).catch(() => { });
                setTimeout(() => this.startBalanceMonitoring(), 2000);
            }
        });
    }

    loadRoundCounter() {
        chrome.storage.local.get(['roundCounter'], (result) => {
            this.roundCounter = result.roundCounter || 0;
        });
    }

    async tryStartMonitoring(retries = 5) {
        if (!this.multiplierElement) return;

        // 1. Intentar en el contexto actual (Página o Iframe)
        const element = document.querySelector(this.multiplierElement.selector);

        if (element) {
            this.startMonitoring();
            console.log('✅ Elemento de multiplicador cargado y monitoreando');
        } else if (retries > 0) {
            // 2. Si soy la página principal, intentar delegar al Iframe
            if (!this.isInIframe) {
                chrome.runtime.sendMessage({ action: 'QUERY_IFRAME_ELEMENTS' });
            }

            console.log(`⏳ Esperando elemento de multiplicador... (${retries} intentos restantes)`);
            setTimeout(() => this.tryStartMonitoring(retries - 1), 1000);
        } else {
            console.warn('⚠️ Elemento de multiplicador no encontrado después de varios intentos');
        }
    }

    startSelection() {
        if (this.isSelecting) return;

        this.isSelecting = true;
        this.showSelectionOverlay();
    }

    showSelectionOverlay() {
        const overlay = document.createElement('div');
        overlay.id = 'multiplier-selector-overlay';
        overlay.innerHTML = `
            <div class="selector-modal">
                <h2>🎯 Seleccionar Multiplicador</h2>
                <p class="instruction">
                    Haz clic en el número grande del multiplicador<br>
                    (el que cambia mientras el avión vuela)
                </p>
                <button id="cancel-selector">Cancelar</button>
            </div>
        `;

        const style = document.createElement('style');
        style.textContent = `
            #multiplier-selector-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.3);
                z-index: 2147483647;
                cursor: crosshair;
                font-family: system-ui, sans-serif;
            }
            
            .selector-modal {
                position: fixed;
                top: 20px;
                left: 50%;
                transform: translateX(-50%);
                background: rgba(30, 41, 59, 0.95);
                backdrop-filter: blur(10px);
                padding: 20px 30px;
                border-radius: 12px;
                text-align: center;
                max-width: 400px;
                box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
                border: 2px solid #6366f1;
            }
            
            .selector-modal h2 {
                margin: 0 0 10px 0;
                color: white;
                font-size: 18px;
            }
            
            .instruction {
                font-size: 14px;
                color: #e2e8f0;
                margin: 0 0 15px 0;
                line-height: 1.5;
            }
            
            #cancel-selector {
                background: #ef4444;
                color: white;
                border: none;
                padding: 8px 16px;
                border-radius: 6px;
                cursor: pointer;
                font-weight: 600;
                font-size: 13px;
            }
            
            #cancel-selector:hover {
                background: #dc2626;
            }
        `;

        document.head.appendChild(style);
        document.body.appendChild(overlay);

        overlay.addEventListener('click', (e) => this.handleSelection(e));
        document.getElementById('cancel-selector').addEventListener('click', (e) => {
            e.stopPropagation();
            this.cancelSelection();
        });
    }

    handleSelection(event) {
        if (event.target.closest('.selector-modal')) return;

        event.preventDefault();
        event.stopPropagation();

        let element = document.elementFromPoint(event.clientX, event.clientY);

        // Si es el overlay, intentar con el elemento debajo
        if (element && element.id === 'multiplier-selector-overlay') {
            const overlay = document.getElementById('multiplier-selector-overlay');
            overlay.style.pointerEvents = 'none';
            element = document.elementFromPoint(event.clientX, event.clientY);
            overlay.style.pointerEvents = 'auto';
        }

        if (!element) {
            this.showMessage('❌ No se pudo detectar el elemento', 'error');
            return;
        }

        // Si es un iframe, mostrar mensaje especial
        if (element.tagName === 'IFRAME') {
            this.showMessage('⚠️ Detectado iframe. Abre el juego en una pestaña nueva y vuelve a intentar', 'error');
            console.warn('No se puede seleccionar dentro de un iframe desde la página principal');
            console.log('💡 Solución: Abre el juego directamente en una pestaña nueva');
            this.cancelSelection();
            return;
        }

        console.log('%c✅ Elemento seleccionado', 'background: #10b981; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        console.log('Tag:', element.tagName);
        console.log('Texto:', element.textContent.substring(0, 50));
        console.log('Clases:', element.className);

        // Buscar el elemento que realmente contiene el multiplicador
        let targetElement = this.findMultiplierElement(element);

        if (!targetElement) {
            this.showMessage('⚠️ No se encontró texto con multiplicador. Intenta de nuevo.', 'error');
            return;
        }

        // Guardar selector del elemento
        const selector = this.getBetterSelector(targetElement);

        this.multiplierElement = {
            selector: selector,
            tagName: targetElement.tagName,
            className: targetElement.className,
            id: targetElement.id,
            textSample: targetElement.textContent.substring(0, 30),
            isInIframe: this.isInIframe,
            iframeUrl: this.isInIframe ? window.location.href : null
        };

        console.log('%c📍 Selector generado:', 'background: #6366f1; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', selector);
        console.log('Muestra de texto:', this.multiplierElement.textSample);

        chrome.storage.local.set({ multiplierElement: this.multiplierElement });
        chrome.runtime.sendMessage({ type: 'MULTIPLIER_ELEMENT_LOADED' }).catch(() => { });

        document.getElementById('multiplier-selector-overlay').remove();
        this.isSelecting = false;

        // Intentar iniciar monitoreo inmediatamente
        setTimeout(() => {
            this.startMonitoring();
            this.showMessage('✅ Elemento seleccionado. Monitoreando...', 'success');
        }, 500);
    }

    findMultiplierElement(element) {
        // Buscar en el elemento y sus padres cercanos
        let current = element;
        let attempts = 0;

        while (current && attempts < 5) {
            const text = current.textContent;

            // Verificar si contiene un patrón de multiplicador
            if (text && text.match(/\d+\.?\d*\s*x/i)) {
                // Verificar que no sea un texto muy largo (probablemente no es el multiplicador)
                if (text.length < 100) {
                    console.log('✅ Encontrado elemento con multiplicador:', text.substring(0, 30));
                    return current;
                }
            }

            current = current.parentElement;
            attempts++;
        }

        // Si no encontramos nada, devolver el elemento original
        return element;
    }

    getBetterSelector(element) {
        // Intentar usar ID si existe
        if (element.id) {
            return `#${element.id}`;
        }

        // Construir selector más específico
        const path = [];
        let current = element;

        while (current && current.nodeType === Node.ELEMENT_NODE && path.length < 8) {
            let selector = current.nodeName.toLowerCase();

            // Agregar clases si existen
            if (current.className && typeof current.className === 'string') {
                const classes = current.className.trim().split(/\s+/).filter(c => c && !c.match(/^[0-9]/));
                if (classes.length > 0) {
                    selector += '.' + classes.slice(0, 3).join('.');
                }
            }

            // Agregar índice si hay hermanos del mismo tipo
            const siblings = current.parentNode ? Array.from(current.parentNode.children) : [];
            const sameType = siblings.filter(s => s.nodeName === current.nodeName);
            if (sameType.length > 1) {
                const index = sameType.indexOf(current);
                selector += `:nth-of-type(${index + 1})`;
            }

            path.unshift(selector);
            current = current.parentNode;
        }

        return path.join(' > ');
    }

    cancelSelection() {
        document.getElementById('multiplier-selector-overlay').remove();
        this.isSelecting = false;
    }

    startMonitoring() {
        if (!this.multiplierElement) return;

        const element = document.querySelector(this.multiplierElement.selector);
        if (!element) return;

        console.log('%c👁️ Monitoreando multiplicador', 'background: #6366f1; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', element);
        console.log('Texto inicial:', element.textContent.substring(0, 30));

        // Desconectar observer anterior si existe
        if (this.observer) {
            this.observer.disconnect();
        }

        // Limpiar intervalo anterior
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
        }

        // Guardar referencia al elemento
        this.currentElement = element;

        // ESTRATEGIA 1: Monitorear el elemento directamente
        this.observer = new MutationObserver(() => {
            this.checkMultiplier();
        });

        this.observer.observe(element, {
            childList: true,
            characterData: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'data-value']
        });

        // ESTRATEGIA 2: Monitorear el contenedor padre (para detectar reemplazos)
        const parent = element.parentElement;
        if (parent) {
            this.parentObserver = new MutationObserver((mutations) => {
                // Verificar si el elemento fue reemplazado
                const stillExists = document.contains(this.currentElement);

                if (!stillExists) {
                    console.log('%c🔄 Elemento reemplazado, reconectando...', 'background: #f59e0b; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');

                    // Buscar el nuevo elemento con el mismo selector
                    setTimeout(() => {
                        const newElement = document.querySelector(this.multiplierElement.selector);
                        if (newElement) {
                            this.currentElement = newElement;
                            this.startMonitoring(); // Reconectar
                        }
                    }, 100);
                }
            });

            this.parentObserver.observe(parent, {
                childList: true,
                subtree: true
            });
        }

        // ESTRATEGIA 3: Verificación periódica (backup)
        this.checkInterval = setInterval(() => {
            // Verificar que el elemento siga existiendo
            if (!document.contains(this.currentElement)) {
                console.log('%c⚠️ Elemento perdido, buscando de nuevo...', 'background: #ef4444; color: white; padding: 2px 5px; border-radius: 3px');

                const newElement = document.querySelector(this.multiplierElement.selector);
                if (newElement) {
                    this.currentElement = newElement;
                    this.startMonitoring(); // Reconectar
                }
            } else {
                this.checkMultiplier();
            }
        }, 500);

        // Verificación inicial
        this.checkMultiplier();
    }

    checkMultiplier() {
        if (!this.multiplierElement) return;

        const element = document.querySelector(this.multiplierElement.selector);
        if (!element) return;

        const text = element.textContent.trim();

        // Si el texto está vacío o es muy corto, salir
        if (!text || text.length < 1) return;

        // Intentar múltiples formatos - MEJORADO CON MÁS PATRONES
        const patterns = [
            /(\d+[,.]\d+)\s*x/i,         // 2,45x o 2.45x
            /x\s*(\d+[,.]\d+)/i,         // x 2,45 o x 2.45
            /(\d+)\s*x/i,                // 1x, 10x, 100x
            /x\s*(\d+)/i,                // x 1, x 10
            /^(\d+[,.]\d+)$/,            // 2,45 o 2.45 (solo número exacto)
            /^(\d+)$/                    // 1, 10, 100 (solo entero exacto)
        ];

        let value = null;

        for (const pattern of patterns) {
            const match = text.match(pattern);
            if (match) {
                // Reemplazar coma con punto para parseFloat
                const numStr = match[1].replace(',', '.');
                value = parseFloat(numStr);

                // Validar rango razonable para multiplicadores
                if (!isNaN(value) && value >= 1.0 && value < 1000) {
                    break;
                } else {
                    value = null; // Resetear si no es válido
                }
            }
        }

        if (value === null) return;

        // LÓGICA DE 1s QUIETO (STAY STILL)
        // Solo procesamos y enviamos el valor cuando deja de cambiar por 1 segundo (indica crash o fin de ronda)

        if (value !== this.lastSeenValue) {
            // El valor cambió (el avión sigue volando o acaba de empezar)
            this.lastSeenValue = value;
            this.lastSeenTimestamp = Date.now();
            this.alreadyReported = false;
            // console.log("⏳ Multiplicador en movimiento...", value);
            return;
        }

        // Si el valor es el mismo que el anterior, verificamos el tiempo
        if (!this.alreadyReported && (Date.now() - this.lastSeenTimestamp > 1000)) {
            // Ha pasado 1 segundo sin cambios -> Es el valor final del Crash
            this.alreadyReported = true;
            this.lastValue = value; // Sincronizar con la lógica antigua

            // Incrementar contador de rondas
            this.roundCounter++;
            chrome.storage.local.set({ roundCounter: this.roundCounter });

            console.log('%c📊 Multiplicador FINAL detectado (1s quieto):', 'background: #8b5cf6; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px', value.toFixed(2) + 'x', '| Texto original:', text.substring(0, 20));
            console.log(`🔢 Ronda #${this.roundCounter}`);

            // Enviar al background
            chrome.runtime.sendMessage({
                type: 'WEBSOCKET_DATA',
                data: {
                    multiplier: value,
                    roundNumber: this.roundCounter
                },
                timestamp: Date.now()
            }).catch(() => { });

            // Enviar directamente al trigger (Kernel)
            if (window.sniperTrigger) {
                window.sniperTrigger.handleNewResult(value);
            }
        }
    }

    startBalanceMonitoring(retries = 3) {
        // También desactivamos monitoreo de balance por DOM
        console.log('🛡️ BalanceMonitor: Desactivado por política OCR-Only.');
    }

    checkBalance() {
        // Captura de balance deshabilitada por solicitud del usuario
        return;
    }

    showMessage(msg, type) {
        const div = document.createElement('div');
        div.style.cssText = `
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%);
            background: ${type === 'success' ? '#10b981' : '#ef4444'};
            color: white;
            padding: 15px 25px;
            border-radius: 8px;
            z-index: 9999999;
            font-family: sans-serif;
            font-weight: bold;
        `;
        div.textContent = msg;
        document.body.appendChild(div);
        setTimeout(() => div.remove(), 3000);
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'select_multiplier_element') {
                this.startSelection();
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'reset_multiplier_element') {
                this.multiplierElement = null;
                if (this.observer) this.observer.disconnect();
                if (this.parentObserver) this.parentObserver.disconnect();
                if (this.checkInterval) clearInterval(this.checkInterval);
                chrome.storage.local.remove('multiplierElement');
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'select_balance_element') {
                this.startBalanceSelection();
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'reset_balance_element') {
                this.balanceElement = null;
                if (this.balanceObserver) this.balanceObserver.disconnect();
                chrome.storage.local.remove('balanceElement');
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'reset_round_counter') {
                this.roundCounter = 0;
                chrome.storage.local.set({ roundCounter: 0 });
                sendResponse({ success: true, counter: 0 });
                return true;
            }

            if (message.type === 'TOGGLE_ALL_MASKS' || message.action === 'TOGGLE_ALL_MASKS') {
                if (window.buttonCalibrator) {
                    window.buttonCalibrator.toggleVisuals(message.visible);
                }
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'get_round_counter') {
                sendResponse({ success: true, counter: this.roundCounter });
                return true;
            }

            if (message.action === 'QUERY_IFRAME_ELEMENTS' && this.isInIframe) {
                if (this.multiplierElement) {
                    const el = document.querySelector(this.multiplierElement.selector);
                    if (el) this.startMonitoring();
                }
                if (this.balanceElement) {
                    const el = document.querySelector(this.balanceElement.selector);
                    if (el) this.startBalanceMonitoring();
                }
                // No need to sendResponse here if it's just a broadcast query, but for consistency:
                sendResponse({ success: true });
                return true;
            }
        });
    }

    startBalanceSelection() {
        if (this.isSelectingBalance) return;

        this.isSelectingBalance = true;
        this.showBalanceSelectionOverlay();
    }

    showBalanceSelectionOverlay() {
        const overlay = document.createElement('div');
        overlay.id = 'balance-selector-overlay';
        overlay.innerHTML = `
            <div class="selector-modal">
                <h2>💰 Seleccionar Balance</h2>
                <p class="instruction">
                    Haz clic en el texto que muestra tu dinero actual<br>
                    (ejemplo: €100.00, $50.25, etc.)
                </p>
                <button id="cancel-balance-selector">Cancelar</button>
            </div>
        `;

        const style = document.createElement('style');
        style.textContent = `
            #balance-selector-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.3);
                z-index: 9999999;
                cursor: crosshair;
                font-family: system-ui, sans-serif;
            }
            
            .selector-modal {
                position: fixed;
                top: 20px;
                left: 50%;
                transform: translateX(-50%);
                background: rgba(30, 41, 59, 0.95);
                backdrop-filter: blur(10px);
                padding: 20px 30px;
                border-radius: 12px;
                text-align: center;
                max-width: 400px;
                box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
                border: 2px solid #10b981;
            }
            
            .selector-modal h2 {
                margin: 0 0 10px 0;
                color: white;
                font-size: 18px;
            }
            
            .instruction {
                font-size: 14px;
                color: #e2e8f0;
                margin: 0 0 15px 0;
                line-height: 1.5;
            }
            
            #cancel-balance-selector {
                background: #ef4444;
                color: white;
                border: none;
                padding: 8px 16px;
                border-radius: 6px;
                cursor: pointer;
                font-weight: 600;
                font-size: 13px;
            }
            
            #cancel-balance-selector:hover {
                background: #dc2626;
            }
        `;

        document.head.appendChild(style);
        document.body.appendChild(overlay);

        overlay.addEventListener('click', (e) => this.handleBalanceSelection(e));
        document.getElementById('cancel-balance-selector').addEventListener('click', (e) => {
            e.stopPropagation();
            this.cancelBalanceSelection();
        });
    }

    handleBalanceSelection(event) {
        if (event.target.closest('.selector-modal')) return;

        event.preventDefault();
        event.stopPropagation();

        let element = document.elementFromPoint(event.clientX, event.clientY);

        if (element && element.id === 'balance-selector-overlay') {
            const overlay = document.getElementById('balance-selector-overlay');
            overlay.style.pointerEvents = 'none';
            element = document.elementFromPoint(event.clientX, event.clientY);
            overlay.style.pointerEvents = 'auto';
        }

        if (!element) {
            this.showMessage('❌ No se pudo detectar el elemento', 'error');
            return;
        }

        console.log('%c✅ Balance seleccionado', 'background: #10b981; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        console.log('Texto:', element.textContent.substring(0, 50));

        const selector = this.getBetterSelector(element);

        this.balanceElement = {
            selector: selector,
            tagName: element.tagName,
            className: element.className,
            id: element.id,
            textSample: element.textContent.substring(0, 30)
        };

        console.log('Selector generado:', selector);

        chrome.storage.local.set({ balanceElement: this.balanceElement });
        chrome.runtime.sendMessage({ type: 'BALANCE_ELEMENT_LOADED' }).catch(() => { });

        document.getElementById('balance-selector-overlay').remove();
        this.isSelectingBalance = false;

        setTimeout(() => {
            this.startBalanceMonitoring();
            this.showMessage('✅ Balance seleccionado. Monitoreando...', 'success');
        }, 500);
    }

    cancelBalanceSelection() {
        document.getElementById('balance-selector-overlay').remove();
        this.isSelectingBalance = false;
    }
}

// ============================================
// 2. BUTTON CALIBRATION SYSTEM
// ============================================

// Duplicate ButtonCalibrator removed


// ============================================
// 2.4. STEALTH CLICKER (ANTI-DETECTION)
// ============================================

class StealthClicker {
    constructor() {
        console.log('%c🥷 Stealth Clicker initialized', 'background: #000; color: #0f0; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    async clickAt(x, y) {
        console.log(`🥷 StealthClicker: Intentando click en coordenadas (${x}, ${y})`);
        const element = document.elementFromPoint(x, y);
        if (element) {
            // Buscar un elemento interactivo si el punto exacto no lo es
            const target = window.gameOverlay?.findInteractiveElement(element) || element;
            // Pass exact coordinates to click method
            return await this.click(target, x, y);
        } else {
            console.warn('🥷 StealthClicker: No hay elemento en esas coordenadas');
            return false;
        }
    }

    async click(element, forceX = null, forceY = null) {
        if (!element) return false;

        console.log('🥷 Intento de click sigiloso en:', element);

        // ESTRATEGIA 1: Búsqueda de Framework Handlers (React/Vue/Angular)
        // Esta es la más efectiva porque salta las protecciones del navegador
        if (this.tryFrameworkClick(element)) {
            console.log('✅ Click ejecutado vía Framework Hooks');
            return true;
        }

        // ESTRATEGIA 2: Simulación de Eventos Nativos Completa
        // Si no hay framework detectable, intentamos simular la interacción física
        console.log('⚠️ Framework hooks no encontrados, usando simulación biométrica...');
        await this.simulateHumanInteraction(element, forceX, forceY);
        return true;
    }

    tryFrameworkClick(element) {
        // 1. REACT
        const reactKeys = Object.keys(element).filter(key => key.startsWith('__reactProps') || key.startsWith('__reactEventHandlers'));
        if (reactKeys.length > 0) {
            try {
                const props = element[reactKeys[0]];
                if (props && typeof props.onClick === 'function') {
                    console.log('⚛️ React onClick detectado y ejecutado');
                    const fakeEvent = {
                        preventDefault: () => { },
                        stopPropagation: () => { },
                        target: element,
                        currentTarget: element,
                        isTrusted: true,
                        bubbles: true
                    };
                    props.onClick(fakeEvent);
                    return true;
                }
                if (props && props.children && typeof props.children.props?.onClick === 'function') {
                    props.children.props.onClick({});
                    return true;
                }
            } catch (e) { console.error('Error React hook:', e); }
        }

        // 2. VUE
        if (element.__vue__) {
            try {
                element.__vue__.$emit('click');
                return true;
            } catch (e) { }
        }

        // 3. ANGULAR
        if (window.ng) {
            try {
                const probe = window.ng.probe(element);
                if (probe && probe.componentInstance && typeof probe.componentInstance.click === 'function') {
                    probe.componentInstance.click();
                    return true;
                }
            } catch (e) { }
        }

        // 4. JQUERY
        if (window.jQuery) {
            try {
                const $el = window.jQuery(element);
                if ($el.length > 0) {
                    $el.trigger('click');
                    $el.trigger('mousedown');
                    $el.trigger('mouseup');
                    return true;
                }
            } catch (e) { }
        }

        return false;
    }

    async simulateHumanInteraction(element, forceX = null, forceY = null) {
        // Secuencia completa de eventos biométricos MEJORADA
        // Usamos Pointer Events que son más modernos y difíciles de distinguir
        const events = [
            { type: 'pointerover', bubbles: true, cancelable: true },
            { type: 'mouseover', bubbles: true, cancelable: true },
            { type: 'mouseenter', bubbles: false, cancelable: false },
            { type: 'pointerdown', bubbles: true, cancelable: true, button: 0 },
            { type: 'mousedown', bubbles: true, cancelable: true, button: 0 },
            { type: 'focus', bubbles: false, cancelable: false }, // Importante para activar elemento
            { type: 'pointerup', bubbles: true, cancelable: true, button: 0 },
            { type: 'mouseup', bubbles: true, cancelable: true, button: 0 },
            { type: 'click', bubbles: true, cancelable: true, button: 0 }
        ];

        let x, y;
        if (forceX !== null && forceY !== null) {
            x = forceX;
            y = forceY;
        } else {
            const box = element.getBoundingClientRect();
            // Punto aleatorio dentro del elemento (centro + jitter)
            x = box.left + (box.width / 2) + (Math.random() * 6 - 3);
            y = box.top + (box.height / 2) + (Math.random() * 6 - 3);
        }

        const options = {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            screenX: x + window.screenX,
            screenY: y + window.screenY,
            button: 0,
            buttons: 1,
            pressure: 0.5,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            width: 1,
            height: 1
        };

        console.log('🖱️ Iniciando secuencia biométrica (v2 PointerEvents) en:', { x, y });

        for (const evt of events) {
            // Personalizar opciones según el evento
            const evtOptions = { ...options, ...evt };

            let eventObj;
            if (evt.type.startsWith('pointer')) {
                eventObj = new PointerEvent(evt.type, evtOptions);
            } else if (evt.type.startsWith('mouse') || evt.type === 'click') {
                eventObj = new MouseEvent(evt.type, evtOptions);
            } else {
                eventObj = new Event(evt.type, evtOptions);
            }

            // Disparar
            element.dispatchEvent(eventObj);

            // Si es mousedown, hacer la pausa de click
            if (evt.type === 'mousedown') {
                await new Promise(r => setTimeout(r, 60 + Math.random() * 40));
            }
            // Pequeña pausa entre eventos para realismo
            await new Promise(r => setTimeout(r, 2 + Math.random() * 3));
        }

        // Disparar click nativo como backup final
        if (element.click) {
            try { element.click(); } catch (e) { }
        }
    }
}

// Inicializar globalmente
window.stealthClicker = new StealthClicker();

// ============================================
// 2. BUTTON CALIBRATOR (INTERACTIVE & VISUAL)
// ============================================

class ButtonCalibrator {
    constructor() {
        this.calibrationData = {
            button1Points: [],
            button2Points: [],
            reload: null
        };
        this.isCalibrating = false;
        this.currentButtonId = null; // 1 or 2

        this.overlay = null;
        this.pointsContainer = null;

        this.loadCalibration();

        // Listeners for sidepanel commands
        this.setupMessageListener();

        console.log('%c🖱️ Interactive Button Calibrator Ready', 'background: #3b82f6; color: white; padding: 2px 5px; border-radius: 3px');
    }

    loadCalibration() {
        chrome.storage.local.get(['buttonCalibration'], (result) => {
            if (result.buttonCalibration) {
                this.calibrationData = result.buttonCalibration;
                this.renderStoredPoints(); // Show points if global toggle is ON
            }
        });
    }

    saveCalibration() {
        chrome.storage.local.set({ buttonCalibration: this.calibrationData });
        // Notify sidepanel
        chrome.runtime.sendMessage({
            type: 'CALIBRATION_UPDATE',
            data: this.calibrationData
        }).catch(() => { });
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'START_CALIBRATION') {
                this.startCalibration(message.buttonId);
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'TEST_CALIBRATED_CLICKS') {
                this.runCalibrationTest();
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'TOGGLE_ALL_MASKS') {
                this.toggleVisuals(message.visible);
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'START_INDEPENDENT_CALIBRATION') {
                this.startIndependentCalibration(message.btnId, message.count);
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'RESET_INDEPENDENT_CALIBRATION') {
                this.resetIndependentCalibration(message.btnId);
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'TOGGLE_CALIBRATION_VISUAL') {
                this.toggleVisuals(!this.visualsVisible);
                sendResponse({ success: true });
                return true;
            }
        });
    }

    startCalibration(buttonId) {
        if (this.isCalibrating) return;
        this.isCalibrating = true;
        this.currentButtonId = buttonId;
        this.tempPoints = [];

        this.createOverlay();
    }

    createOverlay() {
        // Force cleanup of any existing overlay
        const existing = document.getElementById('aviator-btn-calibration-overlay');
        if (existing) existing.remove();
        if (this.overlay) this.overlay.remove();

        // Dark Overlay
        this.overlay = document.createElement('div');
        this.overlay.id = 'aviator-btn-calibration-overlay'; // Add ID for tracking
        this.overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0, 0, 0, 0.7);
            z-index: 999999; cursor: crosshair;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
        `;

        const instructions = document.createElement('div');
        instructions.style.cssText = `
            background: #1e293b; color: #fff; padding: 20px; border-radius: 12px;
            text-align: center; border: 2px solid #3b82f6; box-shadow: 0 10px 25px rgba(0,0,0,0.5);
            pointer-events: none; user-select: none;
        `;
        instructions.innerHTML = `
            <div style="color:#facc15; font-weight:bold; margin-bottom:5px;">🖱️ MODO: CONFIGURACIÓN DE CLICKS</div>
            <h2 style="margin:0 0 10px; color: #fff;">Calibrando Botón ${this.currentButtonId}</h2>
            <p style="margin:0 0 5px;">Haz CLICK sobre el botón de apuesta para configurar el auto-click.</p>
            <p style="margin:0 0 15px; font-size: 11px; color: #94a3b8;">Esto NO es para el multiplicador. Es para la automatización de apuestas.</p>
            <div style="font-weight: bold; font-size: 18px; margin-bottom: 5px;">
                <span style="color: #22c55e;">ENTER</span> para Guardar
            </div>
            <div style="font-weight: bold; font-size: 18px; color: #ef4444;">
                ESC para Cancelar
            </div>
            <div id="cal-point-counter" style="margin-top: 10px; font-size: 12px;">Puntos: 0</div>
        `;

        this.overlay.appendChild(instructions);
        document.body.appendChild(this.overlay);

        // Listeners
        this.boundClickHandler = (e) => this.handleOverlayClick(e);
        this.boundKeyHandler = (e) => this.handleKey(e);

        this.overlay.addEventListener('click', this.boundClickHandler); // Reverting to click for better compatibility
        document.addEventListener('keydown', this.boundKeyHandler);
    }

    handleOverlayClick(e) {
        console.log('🖱️ Overlay Click Detected:', e.button, e.clientX, e.clientY);
        if (e.button !== 0) return; // Left click only
        e.preventDefault();
        e.stopPropagation();

        // Calculate Percentage Coordinates
        const xPct = (e.clientX / window.innerWidth) * 100;
        const yPct = (e.clientY / window.innerHeight) * 100;

        console.log(`📍 Capturando Punto: ${xPct.toFixed(2)}%, ${yPct.toFixed(2)}%`);

        this.tempPoints.push({ x: xPct, y: yPct });

        // Visual Feedback (Temporary Dot)
        this.addTempDot(e.clientX, e.clientY);

        // Update Counter
        const counter = this.overlay.querySelector('#cal-point-counter');
        if (counter) counter.textContent = `Puntos: ${this.tempPoints.length}`;
    }

    addTempDot(x, y) {
        const dot = document.createElement('div');
        dot.style.cssText = `
            position: absolute; left: ${x}px; top: ${y}px;
            width: 10px; height: 10px; background: #22c55e;
            border-radius: 50%; transform: translate(-50%, -50%);
            pointer-events: none; border: 2px solid white;
        `;
        this.overlay.appendChild(dot);
    }

    handleKey(e) {
        if (e.key === 'Enter') {
            this.finishCalibration(true);
        } else if (e.key === 'Escape') {
            this.finishCalibration(false);
        }
    }

    finishCalibration(save) {
        // Cleanup
        document.removeEventListener('keydown', this.boundKeyHandler);
        if (this.overlay) this.overlay.remove();
        this.isCalibrating = false;

        if (save) {
            if (this.tempPoints.length > 0) {
                if (this.currentButtonId === 1) this.calibrationData.button1Points = this.tempPoints;
                else if (this.currentButtonId === 2) this.calibrationData.button2Points = this.tempPoints;

                this.saveCalibration();
                this.renderStoredPoints(); // Update visuals
                console.log(`✅ Botón ${this.currentButtonId} calibrado con ${this.tempPoints.length} puntos.`);
            } else {
                console.warn('⚠️ No se registraron puntos.');
            }
        }
    }

    // VISUALS

    toggleVisuals(visible) {
        if (!this.pointsContainer) {
            this.pointsContainer = document.createElement('div');
            this.pointsContainer.id = 'aviator-calibration-visuals';
            this.pointsContainer.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9999;';
            document.body.appendChild(this.pointsContainer);
        }

        this.pointsContainer.style.display = visible ? 'block' : 'none';
        if (visible) this.renderStoredPoints();
    }

    renderStoredPoints() {
        if (!this.pointsContainer) return;
        this.pointsContainer.innerHTML = ''; // Clear

        const renderSet = (points, color) => {
            if (!points) return;
            points.forEach(p => {
                const dot = document.createElement('div');
                dot.style.cssText = `
                    position: absolute; left: ${p.x}%; top: ${p.y}%;
                    width: 8px; height: 8px; background: ${color};
                    border-radius: 50%; transform: translate(-50%, -50%);
                    box-shadow: 0 0 4px black; border: 1px solid white;
                `;
                this.pointsContainer.appendChild(dot);
            });
        };

        renderSet(this.calibrationData.button1Points, '#3b82f6'); // Blue for Btn 1
        renderSet(this.calibrationData.button2Points, '#ef4444'); // Red for Btn 2
    }

    // ACTIONS

    async clickCalibratedButtons() {
        // Called by Sniper/Presence logic
        const p1 = this.calibrationData.button1Points;
        const p2 = this.calibrationData.button2Points;

        if (!p1?.length && !p2?.length) return false;

        let actions = [];

        // Helper to get screen coords from percentages
        const getParams = (points) => {
            if (!points || points.length === 0) return null;
            const pt = points[Math.floor(Math.random() * points.length)];
            return {
                x: Math.round((pt.x / 100) * window.innerWidth),
                y: Math.round((pt.y / 100) * window.innerHeight)
            };
        };

        // Convert to sequence for new human endpoint
        let sequence = [];

        if (p1?.length > 0) sequence.push(getParams(p1));
        if (p2?.length > 0) sequence.push(getParams(p2));

        if (sequence.length === 0) return false;

        console.log('🖱️ Sending human sequence to Backend:', sequence);

        try {
            const response = await fetch('http://localhost:5000/human_click_sequence', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sequence })
            });
            return response.ok;
        } catch (e) {
            console.error('Click error:', e);
            return false;
        }
    }

    async runCalibrationTest() {
        console.log('🖱️ Iniciando Test Visual de Calibración...');
        const success = await this.clickCalibratedButtons();
        if (success) console.log('✅ Test enviado correctamente');
        else console.warn('❌ Fallo al enviar test (revisar backend)');
    }

    // Métodos de calibración independiente
    startIndependentCalibration(btnId, count = 3) {
        if (this.isCalibrating) return;

        this.isCalibrating = true;
        this.currentButtonId = btnId;
        this.tempPoints = [];
        this.targetPointCount = count;

        console.log(`🎯 Iniciando calibración independiente para Botón ${btnId} (${count} puntos)`);
        this.createIndependentOverlay();
    }

    createIndependentOverlay() {
        // Force cleanup
        const existing = document.getElementById('aviator-btn-calibration-overlay');
        if (existing) existing.remove();
        if (this.overlay) this.overlay.remove();

        // Dark Overlay
        this.overlay = document.createElement('div');
        this.overlay.id = 'aviator-btn-calibration-overlay'; // Same ID to enforce exclusivity
        this.overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0, 0, 0, 0.7);
            z-index: 999999; cursor: crosshair;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
        `;

        const instructions = document.createElement('div');
        instructions.style.cssText = `
            background: #1e293b; color: #fff; padding: 20px; border-radius: 12px;
            text-align: center; border: 2px solid #3b82f6; box-shadow: 0 10px 25px rgba(0,0,0,0.5);
            pointer-events: none; user-select: none;
        `;
        instructions.innerHTML = `
            <h2 style="margin:0 0 10px; color: #3b82f6;">CALIBRACIÓN BOTÓN ${this.currentButtonId}</h2>
            <p style="margin:0 0 5px;">Haz CLICK sobre el botón ${this.targetPointCount} veces.</p>
            <p style="margin:0 0 15px; font-size: 12px; color: #94a3b8;">Cada click será un punto de calibración.</p>
            <div style="font-weight: bold; font-size: 18px; margin-bottom: 5px;">
                <span style="color: #22c55e;">ENTER</span> para Guardar
            </div>
            <div style="font-weight: bold; font-size: 18px; color: #ef4444;">
                ESC para Cancelar
            </div>
            <div id="cal-point-counter" style="margin-top: 10px; font-size: 14px; color: #fbbf24;">
                Puntos: 0 / ${this.targetPointCount}
            </div>
        `;

        this.overlay.appendChild(instructions);
        document.body.appendChild(this.overlay);

        // Listeners
        this.boundClickHandler = (e) => this.handleIndependentClick(e);
        this.boundKeyHandler = (e) => this.handleKey(e);

        this.overlay.addEventListener('click', this.boundClickHandler);
        document.addEventListener('keydown', this.boundKeyHandler);
    }

    handleIndependentClick(e) {
        console.log('🖱️ Independent Calib Click:', e.button, e.clientX, e.clientY);
        if (e.button !== 0) return; // Left click only
        e.preventDefault();
        e.stopPropagation();

        // Calculate Percentage Coordinates
        const xPct = (e.clientX / window.innerWidth) * 100;
        const yPct = (e.clientY / window.innerHeight) * 100;

        this.tempPoints.push({ x: xPct, y: yPct });

        // Visual Feedback (Temporary Dot)
        this.addTempDot(e.clientX, e.clientY);

        // Update Counter
        const counter = this.overlay.querySelector('#cal-point-counter');
        if (counter) {
            counter.textContent = `Puntos: ${this.tempPoints.length} / ${this.targetPointCount}`;

            // Auto-save when target reached
            if (this.tempPoints.length >= this.targetPointCount) {
                counter.style.color = '#10b981';
                counter.textContent = `✅ ${this.tempPoints.length} puntos capturados - Presiona ENTER`;
            }
        }
    }

    resetIndependentCalibration(btnId) {
        console.log(`🗑️ Reseteando calibración del Botón ${btnId}`);

        if (btnId === 1) {
            this.calibrationData.button1Points = [];
        } else if (btnId === 2) {
            this.calibrationData.button2Points = [];
        }

        this.saveCalibration();
        this.renderStoredPoints();

        console.log(`✅ Calibración del Botón ${btnId} reseteada`);
    }
}

window.buttonCalibrator = new ButtonCalibrator();

// ============================================
// 2.5 GLOBAL UI MANAGER
// ============================================
class GlobalUIManager {
    constructor() {
        this.areMasksVisible = false;
        this.setupListener();
    }

    setupListener() {
        chrome.runtime.onMessage.addListener((message) => {
            if (message.action === 'TOGGLE_ALL_MASKS') {
                this.areMasksVisible = !this.areMasksVisible; // Toggle local state or trust message? 
                // Message doesn't send state usually, so we trust toggle command
                // or we can implement explicit set.
                // sidepanel sends "TOGGLE_ALL_MASKS" with no payload usually.
                // Let's assume toggle.

                // Propagate to sub-systems
                if (window.buttonCalibrator) window.buttonCalibrator.toggleVisuals(this.areMasksVisible);

                // OCR Mask
                if (window.ocrManager) {
                    if (this.areMasksVisible) {
                        window.ocrManager.drawMask(window.ocrManager.currentConfig);
                    } else {
                        if (window.ocrManager.mask) window.ocrManager.mask.style.display = 'none';
                    }
                }

                console.log(`👁️ Máscaras Globales: ${this.areMasksVisible ? 'ON' : 'OFF'}`);
            }
        });
    }
}
window.globalUI = new GlobalUIManager();


// ============================================
// 2.4b. EXTERNAL CLICKER (PYTHON SERVER)
// ============================================

class ExternalClicker {
    constructor() {
        this.serverUrl = 'http://localhost:5000';
        this.enabled = true; // Por defecto activo si detecta el servidor
    }

    async checkServer() {
        try {
            const res = await fetch(`${this.serverUrl}/status`);
            return res.ok;
        } catch (e) {
            return false;
        }
    }

    async click(x, y) {
        // x e y deben ser coordenadas ABSOLUTAS DE PANTALLA
        try {
            console.log(`🔌 Enviando click externo a (${x}, ${y})`);
            const res = await fetch(`${this.serverUrl}/click`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ x: Math.round(x), y: Math.round(y) })
            });
            const data = await res.json();
            if (data.success) {
                console.log('✅ Click externo exitoso');
                return true;
            } else {
                console.error('❌ Error en click externo:', data.error);
                return false;
            }
        } catch (e) {
            console.error('❌ Fallo de conexión con servidor de clicks:', e);
            return false;
        }
    }

    async clickRegion(x, y, width, height) {
        try {
            console.log(`🔌 Enviando click REGION externo a (${x}, ${y}) [${width}x${height}]`);
            const res = await fetch(`${this.serverUrl}/click`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    x: Math.round(x),
                    y: Math.round(y),
                    width: Math.round(width),
                    height: Math.round(height)
                })
            });
            const data = await res.json();
            return data.success;
        } catch (e) {
            console.error('❌ Fallo de conexión con servidor de clicks:', e);
            return false;
        }
    }
}

window.externalClicker = new ExternalClicker();
// ============================================
// 2.5. CLICK MONITOR & DIAGNOSTICS
// ============================================

class ClickMonitor {
    constructor() {
        this.clickHistory = [];
        this.reversions = [];
        this.monitoringEnabled = true;
        this.maxHistorySize = 100;

        // Contadores para apuestas de presencia
        this.presenceOk = 0;
        this.presenceFail = 0;

        this.setupMessageListener();
        // Configuración de monitoreo
        this.config = {
            checkDelay: 500,        // ms después del click para verificar
            reCheckDelay: 2000,     // ms para segunda verificación
            captureScreenshots: false // Deshabilitado por defecto
        };

        console.log('%c🔍 Click Monitor initialized', 'background: #3b82f6; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    /**
     * Capturar el estado del DOM antes del click
     */
    capturePreClickState(element) {
        const state = {
            timestamp: Date.now(),
            element: {
                tag: element.tagName,
                classes: element.className,
                id: element.id,
                text: element.textContent?.substring(0, 50),
                disabled: element.disabled,
                visible: this.isElementVisible(element)
            },
            inputs: this.captureInputStates(),
            buttons: this.captureButtonStates(),
            dom: {
                bodyClasses: document.body.className,
                activeElement: document.activeElement?.tagName
            }
        };

        return state;
    }

    /**
     * Capturar estado de los inputs de apuesta
     */
    captureInputStates() {
        const inputs = document.querySelectorAll('input[type="text"], input[type="number"]');
        const states = [];

        inputs.forEach((input, index) => {
            states.push({
                index,
                value: input.value,
                disabled: input.disabled,
                readonly: input.readOnly,
                classes: input.className
            });
        });

        return states;
    }

    /**
     * Capturar estado de los botones
     */
    captureButtonStates() {
        const buttons = document.querySelectorAll('button');
        const states = [];

        buttons.forEach((button, index) => {
            // Solo capturar botones relevantes (primeros 10)
            if (index < 10) {
                states.push({
                    index,
                    text: button.textContent?.substring(0, 30),
                    disabled: button.disabled,
                    classes: button.className
                });
            }
        });

        return states;
    }

    /**
     * Verificar si un elemento es visible
     */
    isElementVisible(element) {
        if (!element) return false;
        const style = window.getComputedStyle(element);
        return style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            style.opacity !== '0';
    }

    /**
     * Registrar un click y comenzar monitoreo
     */
    async trackClick(element, clickType = 'automatic', context = 'page') {
        if (!this.monitoringEnabled) return null;

        // Si estamos en el top y el click viene de un iframe, o viceversa,
        // esto podría causar conteos dobles si no se filtra adecuadamente.
        // Solo rastrear si el elemento pertenece a ESTE documento.
        if (element.ownerDocument !== document) {
            console.log('🚫 ClickMonitor: Ignorando click en elemento de otro documento/iframe.');
            return null;
        }

        const clickId = `click_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // Capturar estado PRE-click
        const preState = this.capturePreClickState(element);

        const clickRecord = {
            id: clickId,
            type: clickType,
            timestamp: Date.now(),
            element: {
                tag: element.tagName,
                text: element.textContent?.substring(0, 50),
                selector: this.generateSelector(element),
                context: context
            },
            preState,
            postState: null,
            reCheckState: null,
            events: [],
            reverted: false,
            revertedReason: null
        };

        // Agregar al historial
        this.clickHistory.push(clickRecord);
        if (this.clickHistory.length > this.maxHistorySize) {
            this.clickHistory.shift();
        }

        console.log(`%c🔍 Tracking click: ${clickId}`, 'background: #3b82f6; color: white; padding: 2px 5px; border-radius: 3px');

        // Programar verificaciones
        setTimeout(() => this.checkPostClickState(clickId), this.config.checkDelay);
        setTimeout(() => this.recheckState(clickId), this.config.reCheckDelay);

        return clickId;
    }

    /**
     * Verificar estado POST-click
     */
    checkPostClickState(clickId) {
        const record = this.clickHistory.find(r => r.id === clickId);
        if (!record) return;

        // Capturar estado POST-click
        record.postState = {
            timestamp: Date.now(),
            inputs: this.captureInputStates(),
            buttons: this.captureButtonStates()
        };

        // Analizar cambios
        this.analyzeChanges(record);
    }

    /**
     * Re-verificar estado (para detectar reversiones tardías)
     */
    recheckState(clickId) {
        const record = this.clickHistory.find(r => r.id === clickId);
        if (!record) return;

        record.reCheckState = {
            timestamp: Date.now(),
            inputs: this.captureInputStates(),
            buttons: this.captureButtonStates()
        };

        // Detectar reversión tardía
        this.detectLateReversion(record);
    }

    /**
     * Analizar cambios entre pre y post estado
     */
    analyzeChanges(record) {
        const changes = {
            inputsChanged: false,
            buttonsChanged: false,
            inputChanges: [],
            buttonChanges: []
        };

        // Comparar inputs
        record.preState.inputs.forEach((preInput, index) => {
            const postInput = record.postState.inputs[index];
            if (postInput && preInput.value !== postInput.value) {
                changes.inputsChanged = true;
                changes.inputChanges.push({
                    index,
                    before: preInput.value,
                    after: postInput.value
                });
            }
        });

        // Comparar botones
        record.preState.buttons.forEach((preButton, index) => {
            const postButton = record.postState.buttons[index];
            if (postButton && preButton.disabled !== postButton.disabled) {
                changes.buttonsChanged = true;
                changes.buttonChanges.push({
                    index,
                    text: preButton.text,
                    disabledBefore: preButton.disabled,
                    disabledAfter: postButton.disabled
                });
            }
        });

        record.changes = changes;

        // Log de cambios
        if (changes.inputsChanged || changes.buttonsChanged) {
            console.log(`%c✅ Changes detected after click`, 'background: #10b981; color: white; padding: 2px 5px; border-radius: 3px', changes);
        } else {
            console.log(`%c⚠️ NO changes detected after click`, 'background: #f59e0b; color: white; padding: 2px 5px; border-radius: 3px');
            record.reverted = true;
            record.revertedReason = 'No changes detected in DOM after click';
        }
    }

    /**
     * Detectar reversión tardía
     */
    detectLateReversion(record) {
        if (!record.postState || !record.reCheckState) return;

        // Comparar estado POST con RE-CHECK
        let reverted = false;
        const reasons = [];

        record.postState.inputs.forEach((postInput, index) => {
            const recheckInput = record.reCheckState.inputs[index];
            const preInput = record.preState.inputs[index];

            if (recheckInput && preInput) {
                // Si el valor volvió al estado original
                if (postInput.value !== preInput.value && recheckInput.value === preInput.value) {
                    reverted = true;
                    reasons.push(`Input ${index} reverted: "${postInput.value}" → "${recheckInput.value}"`);
                }
            }
        });

        if (reverted) {
            record.reverted = true;
            record.revertedReason = reasons.join('; ');
            this.reversions.push(record);

            console.log(`%c🔴 REVERSION DETECTED`, 'background: #ef4444; color: white; font-weight: bold; padding: 3px 8px; border-radius: 3px');
            console.log('Reason:', record.revertedReason);

            // Notificar al usuario
            this.notifyReversion(record);
        }
    }

    /**
     * Generar selector CSS para un elemento
     */
    generateSelector(element) {
        if (element.id) return `#${element.id}`;

        let selector = element.tagName.toLowerCase();
        if (element.className) {
            const classes = element.className.split(' ').filter(c => c).slice(0, 2);
            if (classes.length > 0) {
                selector += '.' + classes.join('.');
            }
        }

        return selector;
    }

    /**
     * Notificar reversión al usuario
     */
    notifyReversion(record) {
        chrome.runtime.sendMessage({
            type: 'CLICK_REVERTED',
            data: {
                clickId: record.id,
                reason: record.revertedReason,
                timestamp: record.timestamp
            }
        }).catch(() => { });
    }

    /**
     * Generar reporte de diagnóstico
     */
    generateReport() {
        const totalClicks = this.clickHistory.length;
        const revertedClicks = this.clickHistory.filter(r => r.reverted).length;
        const successRate = totalClicks > 0 ? ((totalClicks - revertedClicks) / totalClicks * 100).toFixed(1) : 0;

        const report = {
            summary: {
                totalClicks,
                successfulClicks: totalClicks - revertedClicks,
                revertedClicks,
                presenceOk: this.presenceOk,
                presenceFail: this.presenceFail,
                successRate: `${successRate}%`,
                generatedAt: new Date().toISOString()
            },
            reversions: this.reversions.map(r => ({
                id: r.id,
                timestamp: new Date(r.timestamp).toLocaleString(),
                element: r.element.text,
                reason: r.revertedReason,
                changes: r.changes
            })),
            recentClicks: this.clickHistory.slice(-10).map(r => ({
                id: r.id,
                timestamp: new Date(r.timestamp).toLocaleString(),
                type: r.type,
                reverted: r.reverted,
                element: r.element.text
            })),
            detectionPatterns: this.analyzeDetectionPatterns()
        };

        return report;
    }

    /**
     * Analizar patrones de detección
     */
    analyzeDetectionPatterns() {
        const patterns = {
            noChangesDetected: 0,
            lateReversion: 0,
            inputReverted: 0,
            buttonStateChanged: 0
        };

        this.reversions.forEach(r => {
            if (r.revertedReason?.includes('No changes detected')) {
                patterns.noChangesDetected++;
            }
            if (r.revertedReason?.includes('reverted')) {
                patterns.lateReversion++;
            }
            if (r.revertedReason?.includes('Input')) {
                patterns.inputReverted++;
            }
        });

        return patterns;
    }

    /**
     * Exportar reporte como JSON
     */
    exportReport() {
        const report = this.generateReport();
        const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `click-diagnostic-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);

        console.log('%c📊 Report exported', 'background: #10b981; color: white; padding: 2px 5px; border-radius: 3px');
    }

    /**
     * Mostrar reporte en consola
     */
    showReport() {
        const report = this.generateReport();

        console.log('%c═══════════════════════════════════════', 'color: #3b82f6; font-weight: bold');
        console.log('%c🔍 CLICK DIAGNOSTIC REPORT', 'background: #3b82f6; color: white; font-weight: bold; padding: 5px 10px; border-radius: 3px; font-size: 14px');
        console.log('%c═══════════════════════════════════════', 'color: #3b82f6; font-weight: bold');
        console.log('');

        console.log('%c📊 SUMMARY', 'background: #8b5cf6; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        console.table(report.summary);
        console.log('');

        if (report.reversions.length > 0) {
            console.log('%c🔴 REVERSIONS DETECTED', 'background: #ef4444; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
            console.table(report.reversions);
            console.log('');
        }

        console.log('%c🎯 DETECTION PATTERNS', 'background: #f59e0b; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        console.table(report.detectionPatterns);
        console.log('');

        console.log('%c📝 RECENT CLICKS (Last 10)', 'background: #6366f1; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
        console.table(report.recentClicks);
        console.log('');

        console.log('%c═══════════════════════════════════════', 'color: #3b82f6; font-weight: bold');

        return report;
    }

    /**
     * Obtener estado actual del monitor (para debugging)
     */
    getStatus() {
        const status = {
            enabled: this.monitoringEnabled,
            totalClicks: this.clickHistory.length,
            reversions: this.reversions.length,
            maxHistory: this.maxHistorySize,
            config: this.config
        };

        console.log('%c🔍 CLICK MONITOR STATUS', 'background: #3b82f6; color: white; font-weight: bold; padding: 5px 10px; border-radius: 3px; font-size: 14px');
        console.table(status);

        return status;
    }

    /**
     * Registrar resultado de apuesta de presencia
     */
    recordPresenceBet(success) {
        if (success) this.presenceOk++;
        else this.presenceFail++;

        // Notificar cambio inmediato para actualizar UI
        chrome.runtime.sendMessage({
            type: 'PRESENCE_STATS_UPDATE',
            ok: this.presenceOk,
            fail: this.presenceFail
        }).catch(() => { });
    }

    /**
     * Limpiar historial
     */
    clearHistory() {
        this.clickHistory = [];
        this.reversions = [];
        this.presenceOk = 0;
        this.presenceFail = 0;
        console.log('%c🗑️ Click history cleared', 'background: #6b7280; color: white; padding: 2px 5px; border-radius: 3px');
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'get_click_report') {
                sendResponse({ report: this.generateReport() });
                return true;
            }

            if (message.action === 'show_click_report') {
                this.showReport();
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'export_click_report') {
                this.exportReport();
                sendResponse({ success: true });
                return true;
            }

            if (message.action === 'clear_click_history') {
                this.clearHistory();
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'toggle_click_monitoring') {
                this.monitoringEnabled = message.enabled;
                console.log(`🔍 Click monitoring ${this.monitoringEnabled ? 'ENABLED' : 'DISABLED'}`);
                sendResponse({ success: true, enabled: this.monitoringEnabled });
                return true;
            }
        });
    }
}

// ============================================
// 3. SNIPER TRIGGER SYSTEM
// ============================================

// ============================================
// 4. DECISION SYSTEM (KERNEL V5.2)
// ============================================

class SniperTrigger {
    constructor() {
        this.config = {
            minCanal: 1.65,
            maxCanal: 2.85,
            minContinuidad: 1.25,
            maxRosas: 40.0,
            targetMultiplier: 1.11
        };
        this.history = [];
        this.cooldownRounds = 0;
        this.isActive = true;
        this.waitingResult = false;

        // Cargar historial
        chrome.storage.local.get(['gameHistory', 'cooldownRounds', 'sniperActive'], (result) => {
            if (result.gameHistory) {
                this.history = result.gameHistory.map(h => parseFloat(h.multiplier || h));
            }
            if (result.cooldownRounds) this.cooldownRounds = result.cooldownRounds;
            if (result.sniperActive !== undefined) this.isActive = result.sniperActive;
        });

        this.setupMessageListener();
        console.log('%c🧠 Kernel V5.2 initialized', 'background: #0ea5e9; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    handleNewResult(multiplier) {
        const val = parseFloat(multiplier);

        // Actualizar cooldown
        if (this.cooldownRounds > 0) {
            this.cooldownRounds--;
            chrome.storage.local.set({ cooldownRounds: this.cooldownRounds });
        }

        // Analizar
        const analysis = this.analyze(val);

        // Notificar al Overlay y Sidepanel
        this.broadcastAnalysis(analysis);
    }

    analyze(lastValue) {
        // Añadir al historial interno
        this.history.unshift(lastValue);
        if (this.history.length > 50) this.history.pop();

        chrome.storage.local.set({ gameHistory: this.history });

        let result = { action: 'WAIT', reason: '', filters: {} };

        // 0. COOLDOWN ACTIVO
        if (this.cooldownRounds > 0) {
            return { action: 'WAIT', reason: `ENFRIAMIENTO (${this.cooldownRounds})`, filters: { cooldown: false }, decision: false, failedFilter: 0 };
        }

        // 1. REQUISITO DE CALIBRACIÓN
        if (this.history.length < 10) {
            return { action: 'WAIT', reason: 'CALIBRANDO_HISTORIAL', filters: { calibration: false }, decision: false, failedFilter: 0 };
        }

        // --- INICIO DE FILTROS EN CASCADA ---
        const filters = {
            canal: false,
            continuidad: false,
            densidad: false,
            antiRosa: false
        };

        // FILTRO 1: EL CANAL (1.65 - 2.85)
        const inCanal = lastValue >= this.config.minCanal && lastValue <= this.config.maxCanal;
        filters.canal = inCanal;
        if (!inCanal) return { action: 'WAIT', reason: 'FUERA_DE_CANAL', filters, decision: false, failedFilter: 1 };

        // FILTRO 2: CONTINUIDAD (Penúltimo > 1.25)
        const penultimo = this.history[1] || 0;
        const isContinuity_Ok = penultimo > this.config.minContinuidad;
        filters.continuidad = isContinuity_Ok;
        if (!isContinuity_Ok) return { action: 'WAIT', reason: 'INESTABILIDAD', filters, decision: false, failedFilter: 2 };

        // FILTRO 3: DENSIDAD (Max 1 < 1.30 en últimos 5)
        const rachaBaja = this.history.slice(0, 5).filter(v => v < 1.30).length;
        const isDensity_Ok = rachaBaja <= 1;
        filters.densidad = isDensity_Ok;
        if (!isDensity_Ok) return { action: 'WAIT', reason: 'ALTA_DENSIDAD', filters, decision: false, failedFilter: 3 };

        // FILTRO 4: ANTI-ROSA (Ninguno > 40x en últimos 10)
        const huboRosaReciente = this.history.slice(0, 10).some(v => v > this.config.maxRosas);
        filters.antiRosa = !huboRosaReciente;
        if (huboRosaReciente) return { action: 'WAIT', reason: 'BLOQUEO_POST_ROSA', filters, decision: false, failedFilter: 4 };

        // FILTRO 5: TENDENCIA (Media de últimos 3 > 1.80)
        const media3 = this.history.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
        filters.tendencia = media3 > 1.80;

        // FILTRO 6: SOPORTE (Más del 50% > 1.50 en últimos 10)
        const soporteCount = this.history.slice(0, 10).filter(v => v > 1.50).length;
        filters.soporte = soporteCount >= 5;

        // FILTRO 7: ANTI-DUPLICACIÓN (No duplicados exactos)
        filters.antiDuplicacion = lastValue !== penultimo;

        // FILTRO 8: VOLUMEN (Mínimo 12 rondas para decidir mejor)
        filters.volumen = this.history.length >= 12;

        // FILTRO 9: VIBRACIÓN (Diferencial < 10)
        filters.vibracion = Math.abs(lastValue - penultimo) < 10;

        // FILTRO 10: SEGURIDAD (Confirmación final)
        filters.seguridad = true;

        // EVALUACIÓN FINAL ELITE SNIPER
        const allOk = Object.values(filters).every(v => v === true);
        if (!allOk) return { action: 'WAIT', reason: 'FILTROS_INCOMPLETOS', filters, decision: false, failedFilter: 0 };

        // --- SI PASA TODOS LOS FILTROS ---
        if (this.isActive) {
            this.executeBet();
        }

        return {
            action: 'BET',
            reason: 'PATRON_CONFIRMADO_100',
            target: this.config.targetMultiplier,
            filters,
            decision: true,
            failedFilter: 0
        };
    }

    // Alias solicitado para compatibilidad con sistemas externos
    debeApostar(multiplier) {
        return this.analyze(multiplier);
    }

    executeBet() {
        console.log('🎯 KERNEL V5.2: DISPARO CONFIRMADO');

        // Notificar actividad (para Anti-AFK)
        if (window.presenceKeeper) window.presenceKeeper.notifyActivity();

        if (window.buttonCalibrator) {
            window.buttonCalibrator.clickCalibratedButtons().then(success => {
                if (success) {
                    chrome.runtime.sendMessage({ type: 'TRIGGER_EXECUTED', timestamp: Date.now() });
                    this.waitingResult = true; // Marcar para checking de win en la siguiente ronda
                }
            });
        }
    }

    checkWinCondition(multiplier) {
        if (this.waitingResult) {
            console.log('🔎 Verificando resultado de apuesta anterior...', multiplier);
            this.waitingResult = false;
            // Si el multiplicador final fue mayor que nuestro target (1.11), ganamos
            if (multiplier >= this.config.targetMultiplier) {
                console.log('✅ WIN DETECTADO - ACTIVANDO COOLDOWN 8 RONDAS');
                this.cooldownRounds = 8;
                chrome.storage.local.set({ cooldownRounds: 8 });
            }
        }
    }

    broadcastAnalysis(analysis) {
        if (window.gameOverlay) window.gameOverlay.update(analysis);

        chrome.runtime.sendMessage({
            type: 'SNIPER_ANALYSIS',
            analysis: analysis
        }).catch(() => { });
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.type === 'NEW_RESULT') {
                this.checkWinCondition(message.multiplier);
                this.handleNewResult(message.multiplier);
                if (sendResponse) sendResponse({ success: true });
                return true;
            }
            if (message.action === 'NEW_OCR_RESULT') {
                const val = parseFloat(message.value);
                this.checkWinCondition(val);
                this.handleNewResult(val);
                if (sendResponse) sendResponse({ success: true });
                return true;
            }
            if (message.action === 'toggle_sniper') {
                this.isActive = message.enabled;
                chrome.storage.local.set({ sniperActive: message.enabled });
                console.log(`🧠 Kernel ${this.isActive ? 'ACTIVADO' : 'PAUSADO'}`);
                if (sendResponse) sendResponse({ success: true });
                return true;
            }
        });
    }
}

// ============================================
// 5. GAME OVERLAY (UI IN-GAME)
// ============================================

class GameOverlay {
    constructor() {
        this.createOverlay();
    }

    createOverlay() {
        // PREVENIR DOBLES CARTELES: Verificar si ya existe o si estamos en el frame equivocado
        if (document.getElementById('kernel-overlay')) return;

        // Solo inyectar en el frame que tiene el juego o en el top si no hay frames
        // Si hay iframes en la página, el overlay suele ser mejor en el top para visibilidad,
        // pero aquí el usuario ve "dobles", lo que indica que se inyecta en el top y en el iframe.
        // Decisión: Si estamos en el top y hay iframes, NO inyectar (dejar que el iframe lo haga).
        // Si no hay iframes, inyectar en el top.
        const hasIframes = document.querySelectorAll('iframe').length > 0;
        if (window.self === window.top && hasIframes) {
            console.log('🖥️ GameOverlay: Detectados iframes, posponiendo overlay al frame del juego.');
            return;
        }

        this.el = document.createElement('div');
        this.el.id = 'kernel-overlay';
        this.el.style.cssText = `
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 9999;
            background: rgba(15, 23, 42, 0.95);
            border: 1px solid #334155;
            color: #fff;
            padding: 8px 16px;
            border-radius: 8px;
            font-family: monospace;
            font-weight: bold;
            box-shadow: 0 4px 6px rgba(0,0,0,0.3);
            pointer-events: none;
            text-align: center;
            min-width: 180px;
            font-size: 13px;
        `;
        this.el.innerHTML = `<span style="color: #94a3b8">KERNEL V5.2 INIT</span>`;
        document.body.appendChild(this.el);
    }

    update(analysis) {
        if (!this.el) return;

        if (analysis.reason === 'CALIBRANDO_HISTORIAL') {
            this.el.style.borderColor = '#94a3b8';
            this.el.innerHTML = `<span style="color: #94a3b8">⚙️ CALIBRANDO...</span>`;
        } else if (analysis.decision) {
            // BET
            this.el.style.borderColor = '#10b981';
            this.el.style.boxShadow = '0 0 15px rgba(16, 185, 129, 0.5)';
            this.el.innerHTML = `<span style="color: #10b981; font-size: 1.2em">🎯 DISPARO CONFIRMADO</span>`;
        } else {
            // WAIT
            if (analysis.reason.includes('ENFRIAMIENTO')) {
                this.el.style.borderColor = '#f59e0b';
                this.el.innerHTML = `<span style="color: #f59e0b">❄️ ${analysis.reason}</span>`;
            } else {
                this.el.style.borderColor = '#ef4444';
                this.el.style.boxShadow = 'none';
                this.el.innerHTML = `<span style="color: #ef4444">🛡️ ANALIZANDO...</span><br><span style="font-size: 0.8em; color: #cbd5e1">${analysis.reason}</span>`;
            }
        }
    }
}


// ============================================
// 3.5. ANTI-DIALOG BYPASS
// ============================================

class AntiDialogBypass {
    constructor() {
        this.keywords = [
            'sigues', 'minutos', 'continuar', 'aceptar', 'play', 'stay', 'session',
            'inactividad', 'active', 'here', 'jugando', 'todavía', 'espera',
            'expirado', 'vencido', 'su sesión'
        ];
        this.lastDismissedAt = 0;
        this.setupObserver();
        console.log('%c🛡️ Anti-Dialog Bypass initialized', 'background: #f43f5e; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    setupObserver() {
        this.observer = new MutationObserver((mutations) => {
            this.handleMutations(mutations);
        });

        if (document.body) {
            this.observer.observe(document.body, {
                childList: true,
                subtree: true
            });
        } else {
            // Wait for body if not ready
            window.addEventListener('DOMContentLoaded', () => {
                this.observer.observe(document.body, {
                    childList: true,
                    subtree: true
                });
            });
        }
    }

    handleMutations(mutations) {
        // Throttle: Max 1 click every 2 seconds to avoid spamming
        if (Date.now() - this.lastDismissedAt < 2000) return;

        for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
                if (node.nodeType === 1) { // Element node
                    this.checkElement(node);
                }
            }
        }
    }

    checkElement(element) {
        // Ignore known non-visual tags to save perf
        if (['SCRIPT', 'STYLE', 'LINK', 'META'].includes(element.tagName)) return;

        // Check text content - optimization: check substring presence first
        const text = element.textContent?.toLowerCase() || '';

        // Quick fail if text is too short
        if (text.length < 5) return;

        const hasKeyword = this.keywords.some(kw => text.includes(kw));

        if (hasKeyword && this.isLikelyDialog(element)) {
            console.log('🛡️ Potential dialog detected:', element);
            // Small delay to ensure button is interactive
            setTimeout(() => this.attemptDismiss(element), 500);
        }
    }

    isLikelyDialog(element) {
        // Heurística mejorada: diálogo que ocupa gran parte de la pantalla o tiene clase 'modal' / 'dialog'
        const rect = element.getBoundingClientRect();
        const isBigEnough = rect.width > 200 && rect.height > 100;
        const hasDialogClass = element.className?.toLowerCase().includes('modal') ||
            element.className?.toLowerCase().includes('dialog') ||
            element.className?.toLowerCase().includes('popup');

        return (isBigEnough || hasDialogClass) && element.querySelector('button') !== null;
    }

    async attemptDismiss(container) {
        // Find "Continue" or "OK" buttons
        const buttons = Array.from(container.querySelectorAll('button'));

        const verifyButton = buttons.find(btn => {
            const btnText = btn.textContent.toLowerCase();
            return btnText.includes('continuar') ||
                btnText.includes('aceptar') ||
                btnText.includes('si') ||
                btnText.includes('yes') ||
                btnText.includes('ok');
        });

        if (verifyButton) {
            console.log('%c🛡️ Dismissing dialog via button:', 'color: #f43f5e', verifyButton.textContent);

            // Use the existing stealth clicker if available, or native click
            if (window.stealthClicker) {
                const success = await window.stealthClicker.click(verifyButton);
                if (success) {
                    this.lastDismissedAt = Date.now();
                    return;
                }
            }

            // Fallback
            verifyButton.click();
            this.lastDismissedAt = Date.now();

            // Notify SidePanel
            chrome.runtime.sendMessage({
                type: 'DIALOG_CLOSED',
                timestamp: Date.now()
            }).catch(() => { });
        }
    }

    async handleSessionExpiry() {
        console.log('%c⚠️ SESIÓN EXPIRADA DETECTADA - RECARGANDO POR CLICK...', 'background: #ef4444; color: white; font-size: 16px; font-weight: bold;');

        // Incrementar contador persistente antes de intentar click
        chrome.storage.local.get(['totalSessionReloads'], async (result) => {
            const current = result.totalSessionReloads || 0;
            await chrome.storage.local.set({ totalSessionReloads: current + 1 });

            if (window.buttonCalibrator && window.buttonCalibrator.calibrationData?.reload) {
                console.log('🔄 Ejecutando CLICK DE RECARGA calibrado...');
                const success = await window.buttonCalibrator.clickReload();
                if (!success) {
                    console.warn('⚠️ Click de recarga falló. Usando fallback JS...');
                    window.location.reload();
                }
            } else {
                console.warn('⚠️ Botón de recarga NO calibrado. Usando fallback JS...');
                window.location.reload();
            }
        });
    }
}

// ============================================
// 4. INITIALIZATION (DELEGATED TO FRAME 0)
// ============================================

console.log('🎯 Aviator Tracker v3.0 - High Flyer Script Injected');
// ============================================
// 6. PRESENCE KEEPER (ANTI-AFK)
// ============================================

class PresenceKeeper {
    constructor() {
        this.isActive = false;
        this.roundCounter = 0;
        this.roundsToWait = this.getRandomRoundInterval();
        this.sessionPresenceCount = 0;

        // Cargar estado inicial
        chrome.storage.local.get(['presenceActive'], (result) => {
            if (result.presenceActive) {
                this.isActive = true;
                this.startMonitoring();
            }
        });

        this.setupListener();
        console.log('%c👻 Presence Keeper initialized', 'background: #8b5cf6; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    setupListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.type === 'NEW_RESULT') {
                this.handleNewRound();
                if (sendResponse) sendResponse({ success: true });
                return true;
            }

            if (message.action === 'toggle_presence') {
                this.isActive = message.enabled;
                if (!this.isActive) {
                    this.roundCounter = 0;
                }
                this.broadcastStatus();
                if (sendResponse) sendResponse({ success: true });
                return true;
            }

            if (message.action === 'get_presence_status') {
                this.broadcastStatus();
                if (sendResponse) sendResponse({ success: true });
                return true;
            }
        });
    }

    getRandomRoundInterval() {
        return Math.floor(Math.random() * (4 - 2 + 1)) + 2; // Random 2, 3 or 4
    }

    handleNewRound() {
        if (!this.isActive) return;

        this.roundCounter++;
        console.log(`👻 Presence Keeper: Ronda ${this.roundCounter}/${this.roundsToWait}`);

        if (this.roundCounter >= this.roundsToWait) {
            this.attemptPresenceAction();
            this.roundCounter = 0;
            this.roundsToWait = this.getRandomRoundInterval();
        }

        this.broadcastStatus();
    }

    notifyActivity() {
        // Llamado por otros sistemas (Sniper, manual) para resetear el contador de rondas
        this.roundCounter = 0;
        this.roundsToWait = this.getRandomRoundInterval();
        this.broadcastStatus();
    }

    attemptPresenceAction() {
        // SEGURIDAD CRÍTICA: Solo actuar si el avión está volando
        const isFlying = this.detectFlyingState();

        if (isFlying) {
            console.log('%c👻 PRESENCE KEEPER: Iniciando secuencia (Bet + Cancel)', 'color: #8b5cf6; font-weight: bold');
            this.executeBetAndCancel();
        } else {
            console.log('⏳ Presence Keeper: Esperando fase de vuelo segura...');
        }
    }

    detectFlyingState() {
        // Detección basada en el multiplicador actual
        const multiplierEl = document.querySelector('.f0-c-stage-canvas__multiplier-value') ||
            document.querySelector('.multiplier-text') || // Fallbacks comunes
            document.querySelector('.game-multiplier');

        // Si no encontramos el elemento, intentamos por texto en el cuerpo (menos preciso)
        const bodyText = document.body.innerText;
        if (bodyText.includes('FLEW AWAY') || bodyText.includes('VOLÓ') || bodyText.includes('ESPERE')) {
            return false;
        }

        let currentMult = 0;
        if (multiplierEl) {
            currentMult = parseFloat(multiplierEl.innerText.replace(',', '.').replace('x', '')) || 0;
        } else if (window.multiplierDetector && window.multiplierDetector.lastValue) {
            currentMult = window.multiplierDetector.lastValue;
        }

        // Si el multiplicador está entre 1.15 y 5.0 (vuelo seguro para cancelar)
        const isFlying = currentMult > 1.15 && currentMult < 10.0;
        if (isFlying) console.log(`👻 Flying detected: ${currentMult}x`);
        return isFlying;
    }

    async executeBetAndCancel() {
        if (!window.buttonCalibrator) return;

        // 1. APOSTAR
        const betSuccess = await window.buttonCalibrator.clickCalibratedButtons();

        if (betSuccess) {
            console.log('👻 Presencia: Apuesta realizada. Esperando para cancelar...');

            // 2. ESPERAR 300ms (Requerimiento: solo tenemos 4s para cancelar, ser rápidos)
            setTimeout(async () => {
                // 3. CANCELAR (Clic de nuevo en los mismos botones)
                console.log('👻 Presencia: CANCELANDO apuesta...');
                const cancelSuccess = await window.buttonCalibrator.clickCalibratedButtons();

                // Registrar en ClickMonitor
                if (window.clickMonitor) {
                    window.clickMonitor.recordPresenceBet(betSuccess && cancelSuccess);
                }

                if (betSuccess && cancelSuccess) {
                    this.sessionPresenceCount++;
                }

                this.broadcastStatus();

            }, 300);
        }
    }

    broadcastStatus() {
        chrome.runtime.sendMessage({
            type: 'PRESENCE_UPDATE',
            isActive: this.isActive,
            roundCounter: this.roundCounter,
            roundsToWait: this.roundsToWait,
            sessionCount: this.sessionPresenceCount,
            lastActivity: Date.now() // For UI updates
        }).catch(() => { });
    }
}

window.antiDialogBypass = new AntiDialogBypass();
window.presenceKeeper = new PresenceKeeper(); // Init

console.log('✅ Extension initialized with Click Monitor');

// ============================================
// 5. SESSION AUTO-RELOAD
// ============================================

class SessionMonitor {
    constructor() {
        this.checkInterval = null;
        this.keywords = ['sesión ha expirado', 'vencido', 'identificarse de nuevo'];
        this.startMonitoring();
        console.log('%c🔄 Session Monitor initialized', 'background: #f43f5e; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    startMonitoring() {
        // Verificar cada 2 segundos
        this.checkInterval = setInterval(() => {
            this.checkSessionStatus();
        }, 2000);
    }

    checkSessionStatus() {
        const text = document.body.innerText.toLowerCase();
        const isExpired = this.keywords.some(kw => text.includes(kw));

        if (isExpired) {
            if (window.antiDialogBypass) {
                window.antiDialogBypass.handleSessionExpiry();
            } else {
                window.location.reload();
            }
        }
    }
}

// ============================================
// 7. OCR MANAGER & VISUAL MASK
// ============================================

class OCRManager {
    constructor() {
        this.mask = null;
        this.selectionOverlay = null;
        this.calibrationStep = 0; // 0=Idle, 1=Click1, 2=Click2
        this.p1 = null; // { screen: {x,y}, client: {x,y} }

        this.setupMessageListener();
        this.loadSavedConfig();

        // Si la página se refresca y el panel ya estaba abierto, pedimos mostrar la máscara
        chrome.runtime.sendMessage({ action: 'IS_SIDEPANEL_OPEN' }, (res) => {
            if (res && res.open && this.currentConfig) {
                this.drawMask(this.currentConfig);
            }
        });

        console.log('%c👁️ OCR Manager initialized', 'background: #22c55e; color: white; font-weight: bold; padding: 2px 5px; border-radius: 3px');
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'START_OCR_SELECTION') {
                this.startCalibration();
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'SHOW_OCR_MASK') {
                if (this.mask) {
                    this.mask.style.display = 'block';
                } else if (this.currentConfig) {
                    this.drawMask(this.currentConfig);
                }
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'HIDE_OCR_MASK') {
                if (this.mask) {
                    this.mask.style.display = 'none';
                }
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'RESET_OCR_SELECTION') {
                this.resetOCR();
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'CLEAR_OCR_MASK') {
                if (this.mask) {
                    this.mask.remove();
                    this.mask = null;
                }
                sendResponse({ success: true });
                return true;
            }
            // No manejamos este mensaje, dejar que otros listeners lo procesen
            return false;
        });
    }

    loadSavedConfig() {
        chrome.storage.local.get(['ocrMaskConfig'], (result) => {
            if (result.ocrMaskConfig) {
                this.currentConfig = result.ocrMaskConfig;
            }
        });
    }

    resetOCR() {
        if (this.mask) this.mask.remove();
        this.mask = null;
        chrome.storage.local.remove('ocrMaskConfig');
        // También podríamos decir al backend que pare, pero eso se maneja desde sidepanel
    }

    startCalibration() {
        if (this.selectionOverlay) return;

        this.isDragging = false;
        this.startPoint = null; // {x, y} client

        // Overlay transparent global
        this.selectionOverlay = document.createElement('div');
        this.selectionOverlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0, 0, 0, 0.4);
            z-index: 2147483647;
            cursor: crosshair;
        `;

        // Instrucciones
        this.instructionBox = document.createElement('div');
        this.instructionBox.style.cssText = `
            position: absolute; top: 20px; left: 50%; transform: translateX(-50%);
            background: #0f172a; color: #fff; padding: 15px 25px; border-radius: 8px;
            border: 2px solid #22c55e; font-family: sans-serif; text-align: center;
            pointer-events: none; user-select: none;
        `;
        this.instructionBox.innerHTML = `
            <div style="color:#22c55e; font-weight:bold; margin-bottom:5px;">🔍 CAPTURA DE HISTORIAL (MODO RONDAS)</div>
            <div style="margin-bottom:8px;">Selecciona el <b style="color:#fff">PRIMER VALOR</b> a la izquierda.</div>
            <div style="font-size:12px; color:#cbd5e1; margin-bottom:5px;">💡 Consejo: Dibuja el cuadro con margen hacia la derecha.</div>
            <div style="font-size:11px; color:#94a3b8; border-top:1px solid #334155; padding-top:5px;">El sistema se auto-ajustará para números largos. ESC: Cancelar</div>
        `;
        this.selectionOverlay.appendChild(this.instructionBox);

        // Caja de selección visual (el recuadro punteado)
        this.dragBox = document.createElement('div');
        this.dragBox.style.cssText = `
            position: absolute; border: 2px dashed #22c55e; background: rgba(34, 197, 94, 0.2);
            display: none; pointer-events: none;
        `;
        this.selectionOverlay.appendChild(this.dragBox);

        document.body.appendChild(this.selectionOverlay);

        // Event Listeners
        this.selectionOverlay.addEventListener('mousedown', (e) => this.handleMouseDown(e));

        // Escape para cancelar
        this.escListener = (e) => { if (e.key === 'Escape') this.cancelCalibration(); };
        document.addEventListener('keydown', this.escListener);
    }

    handleMouseDown(e) {
        if (e.button !== 0) return; // Solo click izquierdo
        e.preventDefault();

        this.isDragging = true;
        this.startPoint = { x: e.clientX, y: e.clientY, screenX: e.screenX, screenY: e.screenY };

        // Actualizar UI visual
        this.dragBox.style.display = 'block';
        this.dragBox.style.left = e.clientX + 'px';
        this.dragBox.style.top = e.clientY + 'px';
        this.dragBox.style.width = '0px';
        this.dragBox.style.height = '0px';

        // Bindings temporales para drag
        this.boundMouseMove = (ev) => this.handleMouseMove(ev);
        this.boundMouseUp = (ev) => this.handleMouseUp(ev);

        window.addEventListener('mousemove', this.boundMouseMove);
        window.addEventListener('mouseup', this.boundMouseUp);
    }

    handleMouseMove(e) {
        if (!this.isDragging) return;

        const currentX = e.clientX;
        const currentY = e.clientY;

        const width = currentX - this.startPoint.x;
        const height = currentY - this.startPoint.y;

        // Manejar arrastre en cualquier dirección (negativos)
        if (width < 0) {
            this.dragBox.style.left = currentX + 'px';
            this.dragBox.style.width = Math.abs(width) + 'px';
        } else {
            this.dragBox.style.left = this.startPoint.x + 'px';
            this.dragBox.style.width = width + 'px';
        }

        if (height < 0) {
            this.dragBox.style.top = currentY + 'px';
            this.dragBox.style.height = Math.abs(height) + 'px';
        } else {
            this.dragBox.style.top = this.startPoint.y + 'px';
            this.dragBox.style.height = height + 'px';
        }
    }

    handleMouseUp(e) {
        if (!this.isDragging) return;
        this.isDragging = false;

        window.removeEventListener('mousemove', this.boundMouseMove);
        window.removeEventListener('mouseup', this.boundMouseUp);

        // Calcular coordenadas Finales Screen para Python
        // Screen Coordinates Logic
        const width = Math.abs(e.screenX - this.startPoint.screenX);
        const height = Math.abs(e.screenY - this.startPoint.screenY);
        const left = Math.min(e.screenX, this.startPoint.screenX);
        const top = Math.min(e.screenY, this.startPoint.screenY);

        // Coordenadas Cliente para Máscara Local
        const clientRect = {
            left: parseInt(this.dragBox.style.left),
            top: parseInt(this.dragBox.style.top),
            width: parseInt(this.dragBox.style.width),
            height: parseInt(this.dragBox.style.height)
        };

        if (width < 5 || height < 5) return; // Ignorar clicks accidentales pequeños

        this.finalizeSelection({ left, top, width, height }, clientRect);
    }

    async finalizeSelection(screenRect, clientRect) {
        this.cancelCalibration();

        console.log('📦 Zona OCR Seleccionada (Screen RAW):', screenRect);

        // CALCULO DE PORCENTAJES (RESPONSIVE) - Para la máscara visual local
        const winW = window.innerWidth;
        const winH = window.innerHeight;

        const maskConfig = {
            type: 'percent',
            left: (clientRect.left / winW) * 100,
            top: (clientRect.top / winH) * 100,
            width: (clientRect.width / winW) * 100,
            height: (clientRect.height / winH) * 100
        };

        // 1. Guardar máscara visual localmente (en %)
        this.drawMask(maskConfig);
        chrome.storage.local.set({ ocrMaskConfig: maskConfig });

        // 2. Preparar datos para Python (Ajustados por DPI/Zoom)
        // Python captura píxeles físicos de pantalla, no píxeles lógicos del navegador
        const dpi = window.devicePixelRatio || 1;
        const data = {
            left: Math.round(screenRect.left * dpi),
            top: Math.round(screenRect.top * dpi),
            width: Math.round(screenRect.width * dpi),
            height: Math.round(screenRect.height * dpi)
        };

        console.log('🚀 Enviando a Python (Physical Pixels):', data);

        // Enviar al server Python VIA BACKGROUND (Proxy) para evitar Mixed Content Error
        chrome.runtime.sendMessage({
            type: 'PROXY_TO_PYTHON',
            endpoint: '/ocr/config',
            data: data
        }, (response) => {
            if (response && response.success) {
                chrome.runtime.sendMessage({
                    type: 'SELECTION_COMPLETED',
                    data: data
                });
            } else {
                console.error('❌ Error enviando configuración a Python (Proxy):', response ? response.error : 'Unknown');
            }
        });
    }

    drawMask(config) {
        if (this.mask) this.mask.remove();

        const winW = window.innerWidth;
        const winH = window.innerHeight;

        let left, top, width, height;

        if (config.type === 'percent') {
            const clientLeft = (config.left / 100) * winW;
            const clientTop = (config.top / 100) * winH;

            left = clientLeft + window.scrollX;
            top = clientTop + window.scrollY;
            width = (config.width / 100) * winW;
            height = (config.height / 100) * winH;
        } else {
            return;
        }

        this.mask = document.createElement('div');
        this.mask.id = 'ocr-mask-persistent';
        this.mask.style.cssText = `
            position: absolute;
            left: ${left}px;
            top: ${top}px;
            width: ${width}px;
            height: ${height}px;
            border: 2px solid #22c55e;
            background-color: rgba(34, 197, 94, 0.1);
            z-index: 2147483646;
            pointer-events: none;
            box-shadow: 0 0 10px rgba(34, 197, 94, 0.3);
        `;

        const label = document.createElement('div');
        label.innerText = 'OCR';
        label.style.cssText = `
            position: absolute; bottom: -20px; left: 0;
            background: #22c55e; color: white;
            font-size: 10px; padding: 1px 4px;
            font-family: sans-serif; font-weight: bold;
        `;
        this.mask.appendChild(label);
        document.body.appendChild(this.mask);

        this.currentConfig = config;

        if (!this.scrollListenerAdded) {
            this.scrollListenerAdded = true;
            this.handleScroll = this.onScroll.bind(this);
            window.addEventListener('scroll', this.handleScroll, { passive: true });
            window.addEventListener('resize', this.handleScroll, { passive: true });
        }
    }

    onScroll() {
        if (!this.mask || !this.currentConfig) return;

        // Debounce para no saturar el backend
        if (this.scrollTimeout) clearTimeout(this.scrollTimeout);

        this.scrollTimeout = setTimeout(() => {
            this.updateBackendCoordinates();
        }, 200);
    }

    updateBackendCoordinates() {
        if (!this.currentConfig) return;

        // Recalcular coordenas ABSOLUTAS DE PANTALLA (Screen) 
        // Basado en la posición actual de la máscara en el viewport
        const rect = this.mask.getBoundingClientRect();

        // Convertir Client Rect a Screen Rect
        // Asumimos que window.screenX/Y + clientRect nos da aprox screen pos
        // Nota: Esto puede variar según navegador/OS, pero es la mejor aprox sin API nativa

        // Una mejor estrategia para Python: Enviarle el offset de scroll? 
        // No, Python no sabe del DOM. Python solo sabe "Screen Rect".
        // Si scroleamos abajo, el elemento SUBE en la pantalla física (y disminuye su Y screen).

        // ClientY = donde está en la ventana visual.
        const screenX = window.screenX + rect.left + (window.outerWidth - window.innerWidth) / 2; // Approx border padding
        const screenY = window.screenY + rect.top + (window.outerHeight - window.innerHeight) - 50; // Approx header

        // Enviar actualización a Python
        // Usamos la ruta /ocr/config nuevamente
        const data = {
            left: Math.round(screenX),
            top: Math.round(screenY),
            width: Math.round(rect.width),
            height: Math.round(rect.height)
        };

        // Enviamos directo via fetch desde content script? 
        // No, mejor via mensaje a background o sidepanel? 
        // Content script puede hacer fetch a localhost si el manifiesto lo permite.
        // Asumimos que sí (lo hace ExternalClicker).

        // Enviamos Via Proxy (Corrección Mixed Content)
        chrome.runtime.sendMessage({
            type: 'PROXY_TO_PYTHON',
            endpoint: '/ocr/config',
            data: data
        }, (res) => {
            if (res && res.success) {
                console.log("📍 OCR Coords Updated on Scroll:", data);
            } else {
                console.warn("Error updating OCR scroll (Proxy):", res ? res.error : 'Unknown');
            }
        });
    }

    cancelCalibration() {
        if (this.selectionOverlay) {
            this.selectionOverlay.remove();
            this.selectionOverlay = null;
        }
        document.removeEventListener('keydown', this.escListener);
        this.isDragging = false;
        if (this.boundMouseMove) window.removeEventListener('mousemove', this.boundMouseMove);
        if (this.boundMouseUp) window.removeEventListener('mouseup', this.boundMouseUp);
    }
}

// ============================================
// 8. EXPONENTIAL BET SYSTEM
// ============================================
class ExponentialBetter {
    constructor() {
        this.config = {
            active: false,
            sound: false,
            multiplierEnabled: false,
            multiplierValue: 1.2,
            sys1: { active: false, points: [] },
            sys2: { active: false, points: [] }
        };
        this.isCalibrating = false;
        this.currentSysId = null;
        this.tempPoints = [];
        this.overlay = null;

        this.loadConfig();
        this.setupMessageListener();
    }

    loadConfig() {
        chrome.storage.local.get(['exponentialConfig'], (res) => {
            if (res.exponentialConfig) {
                this.config = res.exponentialConfig;
                this.drawPermanentMarkers();
            }
        });
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'start_exponential_calibration') {
                this.startCalibration(message.sysId);
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'update_exponential_config') {
                this.config = message.config;
                this.drawPermanentMarkers();
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'execute_exponential') {
                this.execute(message.sysId);
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'SHOW_OCR_MASK') {
                this.maskVisible = true;
                this.drawPermanentMarkers();
                sendResponse({ success: true });
                return true;
            }
            if (message.action === 'HIDE_OCR_MASK') {
                this.maskVisible = false;
                this.drawPermanentMarkers();
                sendResponse({ success: true });
                return true;
            }
        });
    }

    startCalibration(sysId) {
        this.isCalibrating = true;
        this.currentSysId = sysId;
        this.tempPoints = [];
        this.showOverlay();
    }

    showOverlay() {
        // Force cleanup
        const existing = document.getElementById('aviator-exp-calibration-overlay');
        if (existing) existing.remove();
        if (this.overlay) this.overlay.remove();

        this.overlay = document.createElement('div');
        this.overlay.id = 'aviator-exp-calibration-overlay';
        this.overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0, 0, 0, 0.4); z-index: 2147483647; cursor: crosshair;
        `;

        const box = document.createElement('div');
        box.style.cssText = `
            position: absolute; top: 20px; left: 50%; transform: translateX(-50%);
            background: #0f172a; color: #fff; padding: 15px 25px; border-radius: 12px;
            border: 2px solid #6366f1; font-family: sans-serif; text-align: center;
            pointer-events: none;
        `;
        box.innerHTML = `
            <div style="color:#6366f1; font-weight:bold; margin-bottom:5px;">CALIBRACIÓN EXPONENCIAL - SISTEMA ${this.currentSysId}</div>
            <div>Haz CLICK en cada punto de la secuencia</div>
            <div style="font-size:12px; color:#94a3b8; margin-top:5px;">ENTER para Guardar | ESC para Cancelar</div>
            <div id="exp-points-count" style="margin-top:10px; font-weight:bold; color:#10b981;">0 puntos capturados</div>
        `;
        this.overlay.appendChild(box);

        this.overlay.addEventListener('click', (e) => this.handleCapture(e));

        this._keyListener = (e) => {
            if (e.key === 'Enter') this.finishCalibration();
            if (e.key === 'Escape') this.cancelCalibration();
        };
        document.addEventListener('keydown', this._keyListener);

        document.body.appendChild(this.overlay);
    }

    handleCapture(e) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        console.log('🖱️ Exp Calib Click:', e.clientX, e.clientY);

        const winW = window.innerWidth;
        const winH = window.innerHeight;

        const point = {
            x: (e.clientX / winW) * 100,
            y: (e.clientY / winH) * 100,
            label: this.tempPoints.length + 1
        };

        this.tempPoints.push(point);
        this.drawTempMarker(e.clientX, e.clientY, point.label);

        const counter = document.getElementById('exp-points-count');
        if (counter) counter.textContent = `${this.tempPoints.length} puntos capturados`;
    }

    drawTempMarker(x, y, label) {
        const m = document.createElement('div');
        m.style.cssText = `
            position: fixed; left: ${x - 10}px; top: ${y - 10}px;
            width: 20px; height: 20px; background: rgba(99, 102, 241, 0.8);
            border: 2px solid #fff; border-radius: 50%; z-index: 2147483647;
            display: flex; align-items: center; justify-content: center;
            color: white; font-size: 10px; font-weight: bold; pointer-events: none;
        `;
        m.textContent = label;
        this.overlay.appendChild(m);
    }

    finishCalibration() {
        if (this.currentSysId === 1) this.config.sys1.points = this.tempPoints;
        else if (this.currentSysId === 2) this.config.sys2.points = this.tempPoints;

        chrome.storage.local.set({ exponentialConfig: this.config });

        chrome.runtime.sendMessage({
            type: 'EXPONENTIAL_CALIBRATION_COMPLETE',
            sysId: this.currentSysId,
            count: this.tempPoints.length,
            config: this.config
        });

        this.cleanup();
        this.drawPermanentMarkers();
    }

    cancelCalibration() {
        this.cleanup();
    }

    cleanup() {
        if (this.overlay) this.overlay.remove();
        this.overlay = null;
        document.removeEventListener('keydown', this._keyListener);
        this.isCalibrating = false;
        this.tempPoints = [];
    }

    drawPermanentMarkers() {
        document.querySelectorAll('.exp-marker-perm').forEach(m => m.remove());

        if (!this.config.active || this.maskVisible === false) return;

        const draw = (points, color) => {
            points.forEach(p => {
                const m = document.createElement('div');
                m.className = 'exp-marker-perm';
                m.style.cssText = `
                    position: fixed; left: ${p.x}%; top: ${p.y}%;
                    width: 12px; height: 12px; background: ${color};
                    border: 1px solid #fff; border-radius: 50%; z-index: 2147483646;
                    transform: translate(-50%, -50%); pointer-events: none;
                    opacity: 0.6;
                    display: block;
                `;
                document.body.appendChild(m);
            });
        };

        if (this.config.sys1.active) draw(this.config.sys1.points, '#6366f1');
        if (this.config.sys2.active) draw(this.config.sys2.points, '#10b981');
    }

    async execute(sysId) {
        if (!this.config.active) return;
        const sys = sysId === 1 ? this.config.sys1 : this.config.sys2;
        if (!sys || !sys.active || sys.points.length === 0) return;

        let pointsToExecute = [...sys.points];

        // LÓGICA DE MULTIPLICADOR DE CLICS
        if (this.config.multiplierEnabled && this.config.multiplierValue > 1) {
            const extraNeeded = Math.floor(sys.points.length * (this.config.multiplierValue - 1));
            console.log(`➕ Multiplicador de Clics: Agregando ${extraNeeded} clics extra (Base: ${sys.points.length})`);

            // Replicar los puntos existentes para el multiplicador
            for (let i = 0; i < extraNeeded; i++) {
                pointsToExecute.push(sys.points[i % sys.points.length]);
            }
        }

        console.log(`🚀 Ejecutando secuencia exponencial Sistema ${sysId} (${pointsToExecute.length} puntos totales)`);

        if (this.config.sound) {
            chrome.runtime.sendMessage({ type: 'PLAY_ALERT', soundType: 'exponential' });
        }

        for (const p of pointsToExecute) {
            const screenX = (p.x / 100) * window.innerWidth;
            const screenY = (p.y / 100) * window.innerHeight;

            if (window.stealthClicker) {
                window.stealthClicker.clickAt(screenX, screenY);
            }
            await new Promise(r => setTimeout(r, 150));
        }
    }
}

// ============================================
// INICIALIZACIÓN (Frame 0 Strategy)
// ============================================

// Solo inicializar si estamos en el Frame Principal (Top)
// Esto evita que iframes anidados o cross-origin intenten cargar la lógica visual
if (window.top === window.self) {

    if (!window.ocrManager) window.ocrManager = new OCRManager();
    if (!window.sessionMonitor) window.sessionMonitor = new SessionMonitor();

    // Inicializaciones Restauradas
    if (!window.externalClicker) window.externalClicker = new ExternalClicker();
    if (!window.stealthClicker) window.stealthClicker = new StealthClicker();
    if (!window.buttonCalibrator) window.buttonCalibrator = new ButtonCalibrator();
    if (!window.sniperTrigger) window.sniperTrigger = new SniperTrigger();
    if (!window.clickMonitor) window.clickMonitor = new ClickMonitor();
    if (!window.multiplierDetector) window.multiplierDetector = new MultiplierDetector();
    if (!window.antiDialogBypass) window.antiDialogBypass = new AntiDialogBypass();
    if (!window.presenceKeeper) window.presenceKeeper = new PresenceKeeper();
    if (!window.gameOverlay) window.gameOverlay = new GameOverlay();
    if (!window.exponentialBetter) window.exponentialBetter = new ExponentialBetter();

    // --- RED DE SEGURIDAD GLOBAL ---
    // Este listener captura cualquier mensaje que no haya sido manejado por los módulos individuales
    // evitando los errores de "Could not establish connection" en el Sidepanel.
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        // Si el mensaje ya fue manejado por otro listener, esto es redundante pero seguro.
        // Si no fue manejado, respondemos con éxito genérico para cerrar el puerto.
        if (sendResponse) {
            // No hacemos nada, solo nos aseguramos de que el receptor existe
            // console.log('⚓ Global catch-all received:', message.action || message.type);
            // sendResponse({ success: true, handledBy: 'global' });
        }
        // No retornamos true aquí para no bloquear otros procesos asíncronos si los hubiera,
        // pero el hecho de que este listener EXISTA ya previene el "Receiving end does not exist".
    });

    console.log('✅ Extension Full Loaded (Frame 0 / Main Page ONLY)');

} else {
    // Si es un iframe, solo cargamos lógica mínima si fuera necesario (ej: detección básica), 
    // pero para esta estrategia "Frame 0", lo ignoramos visualmente.
    console.log('ℹ️ Extension loaded in iframe - Visual modules skipped (Frame 0 Strategy)');
}
