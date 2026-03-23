/* ============================================================================
   Minecraft Bot Dashboard — Client Logic
   ============================================================================ */

const API_BASE = '';  // Same origin
let isProcessing = false;

// ── Init ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    initParticles();
    checkStatus();
    setupInput();
    hideViewerOverlay();
    // Poll status every 15s
    setInterval(checkStatus, 15000);
});

// ── Background Particles ──────────────────────────────────────────────────────

function initParticles() {
    const container = document.getElementById('bgParticles');
    const colors = ['#6B3FA0', '#9B59B6', '#4AEDD9', '#50C878', '#FCDB05'];
    for (let i = 0; i < 30; i++) {
        const p = document.createElement('div');
        p.className = 'particle';
        p.style.left = Math.random() * 100 + '%';
        p.style.width = (2 + Math.random() * 4) + 'px';
        p.style.height = p.style.width;
        p.style.background = colors[Math.floor(Math.random() * colors.length)];
        p.style.animationDuration = (8 + Math.random() * 15) + 's';
        p.style.animationDelay = Math.random() * 10 + 's';
        container.appendChild(p);
    }
}

// ── Status Check ──────────────────────────────────────────────────────────────

async function checkStatus() {
    try {
        const res = await fetch(`${API_BASE}/api/status`);
        const data = await res.json();
        updateStatusUI(data);
    } catch (err) {
        updateStatusUI({ initialized: false, mcp_connected: false, tools_count: 0 });
    }
}

function updateStatusUI(data) {
    const dot = document.querySelector('.status-dot');
    const text = document.querySelector('.status-text');
    const toolNum = document.querySelector('.tool-number');

    if (data.initialized && data.mcp_connected) {
        dot.className = 'status-dot connected';
        text.textContent = 'Connected';
    } else {
        dot.className = 'status-dot error';
        text.textContent = 'Disconnected';
    }

    toolNum.textContent = data.tools_count || 0;
}

// ── Input Setup ───────────────────────────────────────────────────────────────

function setupInput() {
    const input = document.getElementById('commandInput');
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendCommand();
        }
    });
}

// ── Send Command ──────────────────────────────────────────────────────────────

async function sendCommand() {
    if (isProcessing) return;

    const input = document.getElementById('commandInput');
    const message = input.value.trim();
    if (!message) return;

    input.value = '';
    isProcessing = true;
    document.getElementById('sendBtn').disabled = true;

    // Remove welcome card if present
    const welcome = document.querySelector('.chat-welcome');
    if (welcome) welcome.remove();

    // Add user message
    addMessage('user', message);

    // Add loading indicator
    const loadingId = addLoading();

    try {
        const res = await fetch(`${API_BASE}/api/command`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message }),
        });

        const data = await res.json();
        removeLoading(loadingId);

        if (data.status === 'success') {
            addBotResponse(data);
        } else if (data.status === 'no_action') {
            addMessage('bot', data.message || 'No tool was needed for that request.', 'info');
        } else if (data.status === 'error') {
            addMessage('bot', `Error: ${data.error || 'Unknown error'}`, 'error');
        } else {
            addMessage('bot', JSON.stringify(data, null, 2), 'info');
        }
    } catch (err) {
        removeLoading(loadingId);
        addMessage('bot', `Connection error: ${err.message}`, 'error');
    } finally {
        isProcessing = false;
        document.getElementById('sendBtn').disabled = false;
        input.focus();
    }
}

// ── Chat Message Helpers ──────────────────────────────────────────────────────

function addMessage(type, text, variant) {
    const container = document.getElementById('chatContainer');
    const msg = document.createElement('div');
    msg.className = `chat-msg ${type}`;

    const label = type === 'user' ? '<i class="fas fa-user"></i> You' : '<i class="fas fa-robot"></i> Bot';
    const variantClass = variant ? variant : (type === 'bot' ? 'success' : '');

    msg.innerHTML = `
        <span class="msg-label">${label}</span>
        <div class="msg-bubble ${variantClass}">${escapeHtml(text)}</div>
    `;

    container.appendChild(msg);
    scrollToBottom();
}

function addBotResponse(data) {
    const container = document.getElementById('chatContainer');
    const msg = document.createElement('div');
    msg.className = 'chat-msg bot';

    let resultHtml = '';
    if (data.result && data.result.length > 0) {
        const resultText = data.result.map(r => {
            if (r.text) return r.text;
            return JSON.stringify(r, null, 2);
        }).join('\n');
        resultHtml = `<div class="msg-result">${escapeHtml(resultText)}</div>`;
    }

    msg.innerHTML = `
        <span class="msg-label"><i class="fas fa-robot"></i> Bot</span>
        <div class="msg-bubble success">
            <div class="msg-tool"><i class="fas fa-wrench"></i> ${escapeHtml(data.tool || 'unknown')}</div>
            ${resultHtml}
        </div>
    `;

    container.appendChild(msg);
    scrollToBottom();
}

let loadingCounter = 0;

function addLoading() {
    const container = document.getElementById('chatContainer');
    const id = `loading-${++loadingCounter}`;
    const msg = document.createElement('div');
    msg.className = 'chat-msg bot loading';
    msg.id = id;
    msg.innerHTML = `
        <span class="msg-label"><i class="fas fa-robot"></i> Bot</span>
        <div class="msg-bubble">
            <span>Thinking</span>
            <div class="loading-dots">
                <span></span><span></span><span></span>
            </div>
        </div>
    `;
    container.appendChild(msg);
    scrollToBottom();
    return id;
}

function removeLoading(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
}

function scrollToBottom() {
    const container = document.getElementById('chatContainer');
    requestAnimationFrame(() => {
        container.scrollTop = container.scrollHeight;
    });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ── Quick Actions ─────────────────────────────────────────────────────────────

function quickCommand(command) {
    const input = document.getElementById('commandInput');
    input.value = command;
    sendCommand();
}

function sendExample(btn) {
    const text = btn.textContent.replace(/^"|"$/g, '');
    const input = document.getElementById('commandInput');
    input.value = text;
    sendCommand();
}

// ── Viewer ────────────────────────────────────────────────────────────────────

function reloadViewer() {
    const frame = document.getElementById('viewerFrame');
    frame.src = frame.src;
}

function hideViewerOverlay() {
    const frame = document.getElementById('viewerFrame');
    const overlay = document.getElementById('viewerOverlay');

    frame.addEventListener('load', () => {
        setTimeout(() => overlay.classList.add('hidden'), 500);
    });

    // Fallback: hide after 5s even if load event doesn't fire
    setTimeout(() => overlay.classList.add('hidden'), 5000);
}
