let supabaseUrl = localStorage.getItem('GastoX_SB_URL') || 'https://hjbyrdrqmkuzmqbdldgh.supabase.co';
let supabaseKey = localStorage.getItem('GastoX_SB_KEY') || 'sb_publishable__AmF3YTGsoZvuiEs7yemaw_yxwAcmOk';
let sb = null;

// Auth Module Elements
const authModule = document.getElementById('auth-module');
const adminModule = document.getElementById('admin-module');
const userModule = document.getElementById('user-module');
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const configModal = document.getElementById('config-modal');

// Dashboard Elements
const movementsTableBody = document.getElementById('movements-table-body');
const totalIncomeEl = document.getElementById('total-income');
const totalExpensesEl = document.getElementById('total-expenses');
const totalBalanceEl = document.getElementById('total-balance');
const movementForm = document.getElementById('movement-form');

// Charts
let expensePieChart = null;
let incomePieChart = null;
let monthlyBarChart = null;

let currentUser = null;
let lastLoadedData = [];

// Initialization
function init() {
    // Inicializar cliente de Supabase
    try {
        sb = supabase.createClient(supabaseUrl, supabaseKey);
        checkSession();
        setupEventListeners();
    } catch (e) {
        console.error("Error al conectar con Supabase:", e);
        showToast("Error de conexión. Verifique la consola.", "error");
    }
}

async function checkSession() {
    const { data: { session } } = await sb.auth.getSession();
    if (session) {
        handleUserSession(session.user);
    }
}

function setupEventListeners() {
    // Theme Switcher
    document.getElementById('theme-toggle').onclick = toggleTheme;

    document.getElementById('filter-tipo').onchange = loadDashboardData;
    document.getElementById('filter-fecha').oninput = loadDashboardData;
    document.getElementById('chart-start-date').oninput = updateSlicerBounds;
    document.getElementById('chart-end-date').oninput = updateSlicerBounds;

    const slicerStart = document.getElementById('date-slicer-start');
    const slicerEnd = document.getElementById('date-slicer-end');
    
    function updateDisplayOnSlide() {
        if (!slicerStart || !slicerEnd) return;
        
        let startVal = parseInt(slicerStart.value);
        let endVal = parseInt(slicerEnd.value);
        
        if (startVal > endVal) {
            if (this.id === 'date-slicer-start') {
                slicerStart.value = endVal;
                startVal = endVal;
            } else {
                slicerEnd.value = startVal;
                endVal = startVal;
            }
        }
        
        const formatD = (val) => {
            const dObj = new Date(val);
            return `${dObj.getUTCFullYear()}-${String(dObj.getUTCMonth()+1).padStart(2,'0')}-${String(dObj.getUTCDate()).padStart(2,'0')}`;
        };
        
        document.getElementById('slicer-display').textContent = `Periodo: ${formatD(startVal)} a ${formatD(endVal)}`;
        
        const minVal = parseInt(slicerStart.min);
        const maxVal = parseInt(slicerStart.max);
        if (maxVal > minVal) {
            const percent1 = ((startVal - minVal) / (maxVal - minVal)) * 100;
            const percent2 = ((endVal - minVal) / (maxVal - minVal)) * 100;
            document.getElementById('slider-track').style.background = `linear-gradient(to right, var(--glass-border) ${percent1}%, var(--accent-blue) ${percent1}%, var(--accent-blue) ${percent2}%, var(--glass-border) ${percent2}%)`;
        }

        refreshStats();
    }

    if (slicerStart) slicerStart.addEventListener('input', updateDisplayOnSlide);
    if (slicerEnd) slicerEnd.addEventListener('input', updateDisplayOnSlide);

    document.getElementById('btn-export-excel').onclick = exportToExcel;

    // Form Interactions
    document.getElementById('mv-tipo').addEventListener('change', updateClasificacionOptions);
    updateClasificacionOptions(); // Load initial options
}

function updateClasificacionOptions() {
    const tipo = document.getElementById('mv-tipo').value;
    const clSelect = document.getElementById('mv-clasificacion');
    clSelect.innerHTML = '';

    let opciones = [];
    if (tipo === 'ingreso') {
        opciones = ['Salario', 'Ganancia ocasional', 'Pago deuda', 'Regalo', 'Donación'];
    } else {
        opciones = ['Comida', 'Transporte', 'Servicios', 'Ropa', 'Otro'];
    }

    opciones.forEach(opt => {
        const option = document.createElement('option');
        option.value = opt;
        option.textContent = opt;
        clSelect.appendChild(option);
    });
}

// 1. AUTH MODULE LOGIC
function switchAuth(type) {
    document.getElementById('login-section').style.display = type === 'login' ? 'block' : 'none';
    document.getElementById('register-section').style.display = type === 'register' ? 'block' : 'none';
}

function togglePassword(id) {
    const field = document.getElementById(id);
    const icon = field.nextElementSibling.querySelector('i');
    if (field.type === 'password') {
        field.type = 'text';
        icon.classList.replace('fa-eye', 'fa-eye-slash');
    } else {
        field.type = 'password';
        icon.classList.replace('fa-eye-slash', 'fa-eye');
    }
}

loginForm.onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    if (email === 'admin' && password === 'administrador') {
        showAdminPanel();
        return;
    }

    const { data, error } = await sb.auth.signInWithPassword({ email, password });

    if (error) {
        if (error.message.includes('Invalid login credentials')) {
            showToast('El usuario no existe o la contraseña es incorrecta.', 'error');
        } else {
            showToast(error.message, 'error');
        }
    } else {
        handleUserSession(data.user);
    }
};

registerForm.onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('register-name').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;
    const confirmPass = document.getElementById('register-confirm').value;

    if (password !== confirmPass) {
        showToast('Las contraseñas no coinciden', 'error');
        return;
    }

    const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { nombre: name } }
    });

    if (error) showToast(error.message, 'error');
    else {
        showToast('Registro exitoso. Revisa tu correo para confirmar la cuenta.', 'success');
        switchAuth('login');
    }
};

async function handleUserSession(user) {
    // Check if user is active
    const { data: profile } = await sb.from('login').select('estado, nombre, created_at, es_admin').eq('id', user.id).single();

    if (!profile) {
        showToast('El usuario no ha sido creado en el sistema. Por favor, regístrese.', 'error');
        await sb.auth.signOut();
        return;
    }

    // Check trial period (30 days)
    const registrationDate = new Date(profile.created_at);
    const today = new Date();
    const diffTime = Math.abs(today - registrationDate);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays > 30 && profile.estado === 'Activo' && !profile.es_admin) {
        // Automatically deactivate if past trial and not admin
        await sb.from('login').update({ estado: 'Inactivo' }).eq('id', user.id);
        profile.estado = 'Inactivo';
    }

    if (profile.estado === 'Inactivo') {
        showToast('Periodo de prueba finalizado o cuenta desactivada. Contacte al administrador.', 'error');
        await sb.auth.signOut();
        return;
    }

    currentUser = user;
    document.getElementById('user-display-name').textContent = profile?.nombre || user.email.split('@')[0];

    // Setear fechas por defecto
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1).toISOString().split('T')[0];
    const todayStr = now.toISOString().split('T')[0];
    
    document.getElementById('chart-start-date').value = startOfYear;
    document.getElementById('chart-end-date').value = todayStr;

    showModule('user');
    loadDashboardData();
}

// 2. ADMIN MODULE LOGIC
async function showAdminPanel() {
    showModule('admin');
    loadAdminUsers();
}

async function loadAdminUsers() {
    const { data, error } = await sb.from('login').select('*').neq('email', 'admin');
    if (error) {
        showToast('Error cargando perfiles: ' + error.message, 'error');
        return;
    }

    const body = document.getElementById('admin-table-body');
    body.innerHTML = '';
    data.forEach(u => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${u.nombre || 'N/A'}</td>
            <td>${u.email}</td>
            <td><span class="status-tag">${u.estado}</span></td>
            <td>
                <button class="btn-toggle-status ${u.estado === 'Activo' ? 'btn-inactive' : 'btn-active'}" 
                    onclick="toggleUserStatus('${u.id}', '${u.estado}')">
                    ${u.estado === 'Activo' ? 'Desactivar' : 'Activar'}
                </button>
            </td>
        `;
        body.appendChild(row);
    });
}

window.toggleUserStatus = async (id, currentEstado) => {
    const nuevoEstado = currentEstado === 'Activo' ? 'Inactivo' : 'Activo';
    const { error } = await sb.from('login').update({ estado: nuevoEstado }).eq('id', id);
    if (error) showToast(error.message, 'error');
    else loadAdminUsers();
};

function exitAdmin() {
    showModule('auth');
}

// 3. USER MODULE LOGIC (DASHBOARD)
async function loadDashboardData() {
    try {
        const filterTipo = document.getElementById('filter-tipo').value;
        const filterFecha = document.getElementById('filter-fecha').value;

        let query = sb.from('movimientos').select('*').eq('user_id', currentUser.id);

        if (filterTipo !== 'all') query = query.eq('tipo', filterTipo);

        if (filterFecha) {
            query = query.eq('fecha', filterFecha);
        } else {
            // Predeterminado al mes actual si no hay fecha seleccionada
            const today = new Date();
            const firstDay = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0];
            const nextMonthFirstDay = new Date(today.getFullYear(), today.getMonth() + 1, 1).toISOString().split('T')[0];
            query = query.gte('fecha', firstDay).lt('fecha', nextMonthFirstDay);
        }

        const { data, error } = await query.order('fecha', { ascending: false });
        if (error) throw error;

        renderTable(data);

        // Load full user data for stats sidebar (current month)
        loadMonthlyStats();
        loadFiveMonthsHistory();
    } catch (error) {
        console.error(error);
    }
}

async function loadFiveMonthsHistory() {
    const today = new Date();
    // 5 months ago
    const pastDate = new Date(today.getFullYear(), today.getMonth() - 4, 1).toISOString();

    const { data, error } = await sb.from('movimientos')
        .select('fecha, tipo, valor')
        .eq('user_id', currentUser.id)
        .gte('fecha', pastDate);

    if (error) return;

    const monthsData = {};
    const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

    // Initialize 5 months zeroed
    for (let i = 4; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthsData[key] = { label: `${monthNames[d.getMonth()]} ${d.getFullYear()}`, balance: 0 };
    }

    // Accumulate
    data.forEach(m => {
        const k = m.fecha.substring(0, 7);
        if (monthsData[k]) {
            const v = parseFloat(m.valor);
            if (m.tipo === 'ingreso') monthsData[k].balance += v;
            else monthsData[k].balance -= v;
        }
    });

    const historyContainer = document.getElementById('five-months-history');
    historyContainer.innerHTML = '';

    Object.keys(monthsData).sort().reverse().forEach(k => {
        const item = monthsData[k];
        const color = item.balance >= 0 ? 'var(--accent-income)' : 'var(--accent-expense)';
        historyContainer.innerHTML += `
            <div style="display: flex; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid var(--glass-border);">
                <span>${item.label}</span>
                <strong style="color: ${color}">$${item.balance.toLocaleString()}</strong>
            </div>
        `;
    });
}

async function loadMonthlyStats() {
    const now = new Date();
    // Traer todos los movimientos desde inicio de año (para llenar las gráficas y permitir rango)
    const firstDay = new Date(now.getFullYear(), 0, 1).toISOString();

    const { data, error } = await sb.from('movimientos')
        .select('*')
        .eq('user_id', currentUser.id)
        .gte('fecha', firstDay);

    if (error) return;
    lastLoadedData = data;
    calculateSummary(data);
    updateSlicerBounds();
}

function calculateSummary(data) {
    let inc = 0, exp = 0;
    data.forEach(m => {
        const v = parseFloat(m.valor);
        if (m.tipo === 'ingreso') inc += v; else exp += v;
    });

    const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    const currentMonthName = monthNames[new Date().getMonth()];

    const labelEl = document.getElementById('balance-label');
    if (labelEl) labelEl.textContent = `Saldo ${currentMonthName}`;

    totalIncomeEl.textContent = `$${inc.toLocaleString()}`;
    totalExpensesEl.textContent = `$${exp.toLocaleString()}`;
    totalBalanceEl.textContent = `$${(inc - exp).toLocaleString()}`;
}

function renderTable(data) {
    movementsTableBody.innerHTML = '';
    data.forEach(m => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${m.fecha}</td>
            <td><span class="tag tag-${m.tipo}">${m.tipo}</span></td>
            <td>${m.clasificacion}</td>
            <td>${m.metodo_pago || '-'}</td>
            <td>${m.comentario || '-'}</td>
            <td>${m.adjuntos ? `<a href="${m.adjuntos}" target="_blank" style="color:var(--accent-blue);"><i class="fas fa-file-alt"></i> Ver</a>` : '-'}</td>
            <td class="val-${m.tipo}">${m.tipo === 'ingreso' ? '+' : '-'}$${parseFloat(m.valor).toLocaleString()}</td>
            <td><button onclick="deleteMovement('${m.id}')" class="btn-del"><i class="fas fa-trash"></i></button></td>
        `;
        movementsTableBody.appendChild(row);
    });
}

movementForm.onsubmit = async (e) => {
    e.preventDefault();

    // Configurar botón
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
    submitBtn.disabled = true;

    // Subir Archivo Adjunto si existe
    const fileInput = document.getElementById('mv-adjunto');
    let adjuntoUrl = null;

    if (fileInput.files.length > 0) {
        const file = fileInput.files[0];
        const fileExt = file.name.split('.').pop();
        const fileName = `${currentUser.id}_${Date.now()}.${fileExt}`;

        const { error: uploadError } = await sb.storage.from('adjuntos').upload(fileName, file);

        if (uploadError) {
            submitBtn.innerHTML = originalText; submitBtn.disabled = false;
            showToast('Error cargando el archivo: ' + uploadError.message, 'error');
            return;
        }

        const { data: publicUrlData } = sb.storage.from('adjuntos').getPublicUrl(fileName);
        adjuntoUrl = publicUrlData.publicUrl;
    }

    const mv = {
        user_id: currentUser.id,
        tipo: document.getElementById('mv-tipo').value,
        valor: parseFloat(document.getElementById('mv-valor').value),
        fecha: document.getElementById('mv-fecha').value,
        clasificacion: document.getElementById('mv-clasificacion').value,
        metodo_pago: document.getElementById('mv-metodo-pago').value,
        comentario: document.getElementById('mv-comentario').value,
        adjuntos: adjuntoUrl
    };

    const { error } = await sb.from('movimientos').insert([mv]);

    submitBtn.innerHTML = originalText;
    submitBtn.disabled = false;

    if (error) {
        showToast(error.message, 'error');
    } else {
        showToast('Registro exitoso', 'success');
        movementForm.reset();
        loadDashboardData();
    }
};

window.deleteMovement = async (id) => {
    if (!confirm('¿Eliminar este registro?')) return;
    const { error } = await sb.from('movimientos').delete().eq('id', id);
    if (error) showToast(error.message, 'error');
    else loadDashboardData();
};

// Charts Logic
function updateSlicerBounds() {
    const startStr = document.getElementById('chart-start-date').value;
    const endStr = document.getElementById('chart-end-date').value;
    const slicerStart = document.getElementById('date-slicer-start');
    const slicerEnd = document.getElementById('date-slicer-end');
    const display = document.getElementById('slicer-display');

    if (startStr && endStr && slicerStart && slicerEnd) {
        const start = new Date(startStr + "T00:00:00Z").getTime();
        const end = new Date(endStr + "T00:00:00Z").getTime();

        if (start <= end) {
            slicerStart.disabled = false;
            slicerEnd.disabled = false;
            
            slicerStart.min = start;
            slicerStart.max = end;
            slicerStart.value = start;
            
            slicerEnd.min = start;
            slicerEnd.max = end;
            slicerEnd.value = end;
            
            document.getElementById('slider-track').style.background = `var(--accent-blue)`;
            
            display.textContent = `Periodo: ${startStr} a ${endStr}`;
            refreshStats();
            return;
        }
    }
    
    if (slicerStart) slicerStart.disabled = true;
    if (slicerEnd) slicerEnd.disabled = true;
    const track = document.getElementById('slider-track');
    if (track) track.style.background = 'var(--glass-border)';
    if (display) display.textContent = "";

    refreshStats();
}

function refreshStats() {
    let start = document.getElementById('chart-start-date').value;
    let end = document.getElementById('chart-end-date').value;

    const slicerStart = document.getElementById('date-slicer-start');
    const slicerEnd = document.getElementById('date-slicer-end');
    
    if (slicerStart && !slicerStart.disabled && slicerEnd && !slicerEnd.disabled) {
        const formatD = (val) => {
            const dObj = new Date(parseInt(val));
            return `${dObj.getUTCFullYear()}-${String(dObj.getUTCMonth()+1).padStart(2,'0')}-${String(dObj.getUTCDate()).padStart(2,'0')}`;
        };
        start = formatD(slicerStart.value);
        end = formatD(slicerEnd.value);
    }

    let filtered = lastLoadedData;
    if (start) filtered = filtered.filter(m => m.fecha >= start);
    if (end) filtered = filtered.filter(m => m.fecha <= end);

    updatePieCharts(filtered);
    updateBarChart(filtered);
}

function updatePieCharts(data) {
    // Gastos
    const expCounts = {};
    const incCounts = {};

    data.forEach(m => {
        if (m.tipo === 'egreso') expCounts[m.clasificacion] = (expCounts[m.clasificacion] || 0) + parseFloat(m.valor);
        if (m.tipo === 'ingreso') incCounts[m.clasificacion] = (incCounts[m.clasificacion] || 0) + parseFloat(m.valor);
    });

    const expCtx = document.getElementById('expense-pie-chart').getContext('2d');
    if (expensePieChart) expensePieChart.destroy();
    expensePieChart = new Chart(expCtx, {
        type: 'doughnut',
        data: {
            labels: Object.keys(expCounts),
            datasets: [{ data: Object.values(expCounts), backgroundColor: ['#f43f5e', '#f59e0b', '#8b5cf6', '#06b6d4', '#475569'], borderWidth: 0 }]
        },
        options: { plugins: { legend: { position: 'bottom', labels: { color: getComputedStyle(document.body).getPropertyValue('--text-primary') } } } }
    });

    const incCtx = document.getElementById('income-pie-chart').getContext('2d');
    if (incomePieChart) incomePieChart.destroy();
    incomePieChart = new Chart(incCtx, {
        type: 'doughnut',
        data: {
            labels: Object.keys(incCounts),
            datasets: [{ data: Object.values(incCounts), backgroundColor: ['#10b981', '#3b82f6', '#8b5cf6', '#eab308', '#14b8a6'], borderWidth: 0 }]
        },
        options: { plugins: { legend: { position: 'bottom', labels: { color: getComputedStyle(document.body).getPropertyValue('--text-primary') } } } }
    });
}

function updateBarChart(data) {
    const monthly = {};
    data.forEach(m => {
        const k = m.fecha.substring(0, 7);
        if (!monthly[k]) monthly[k] = { i: 0, e: 0 };
        if (m.tipo === 'ingreso') monthly[k].i += parseFloat(m.valor); else monthly[k].e += parseFloat(m.valor);
    });

    const months = Object.keys(monthly).sort();
    const ctx = document.getElementById('monthly-bar-chart').getContext('2d');
    if (monthlyBarChart) monthlyBarChart.destroy();
    monthlyBarChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: months,
            datasets: [
                { label: 'Ingresos', data: months.map(m => monthly[m].i), backgroundColor: '#10b981' },
                { label: 'Egresos', data: months.map(m => monthly[m].e), backgroundColor: '#f43f5e' }
            ]
        },
        options: { scales: { y: { beginAtZero: true } } }
    });
}

// Utility
function showModule(name) {
    [authModule, adminModule, userModule].forEach(m => m.style.display = 'none');
    const target = document.getElementById(name + '-module');
    target.style.display = 'flex';

    // Clear forms if showing auth
    if (name === 'auth') {
        loginForm.reset();
        registerForm.reset();
    }
}

function toggleTheme() {
    const body = document.documentElement;
    const btn = document.getElementById('theme-toggle').querySelector('i');
    if (body.getAttribute('data-theme') === 'light') {
        body.setAttribute('data-theme', 'dark');
        btn.classList.replace('fa-moon', 'fa-sun');
    } else {
        body.setAttribute('data-theme', 'light');
        btn.classList.replace('fa-sun', 'fa-moon');
    }
}

function showToast(msg, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerText = msg;
    document.getElementById('notification-container').appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
}

async function logout() {
    await sb.auth.signOut();
    showModule('auth');
}

function exportToExcel() {
    if (lastLoadedData.length === 0) {
        showToast('No hay datos para exportar', 'error');
        return;
    }

    const dataToExport = lastLoadedData.map(m => ({
        Fecha: m.fecha,
        Tipo: m.tipo,
        Categoría: m.clasificacion,
        'Tipo Pago': m.metodo_pago || '',
        Comentario: m.comentario || '',
        Adjunto: m.adjuntos || 'Sin Adjunto',
        Valor: m.valor
    }));

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Movimientos");

    // Download file
    XLSX.writeFile(workbook, `Mis_Gastos_${new Date().toISOString().split('T')[0]}.xlsx`);
    showToast('Archivo Excel descargado', 'success');
}

function saveAndInit() {
    const url = document.getElementById('sb-url').value;
    const key = document.getElementById('sb-key').value;
    if (url && key) {
        localStorage.setItem('GastoX_SB_URL', url);
        localStorage.setItem('GastoX_SB_KEY', key);
        location.reload();
    } else {
        alert('Ingresa las credenciales');
    }
}

init();
