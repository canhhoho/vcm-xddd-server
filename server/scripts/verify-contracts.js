#!/usr/bin/env node
/**
 * VCM XDDD — Verify page Contract
 *
 * Kiểm tra bằng assertion trên API thật + DB thật. Cần backend đang chạy ở :3001.
 *
 *   node scripts/verify-contracts.js --allow-writes        # chạy tất cả
 *   node scripts/verify-contracts.js 1.2 --allow-writes    # chỉ nhóm phân quyền
 *
 * Tự tạo 6 user test (xem USERS) rồi xoá lúc kết thúc, và tự dọn
 * hợp đồng có prefix VERIFY- mà nó sinh ra.
 */
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

const args = process.argv.slice(2);
const ALLOW_WRITES = args.includes('--allow-writes');
const ONLY = args.find(a => !a.startsWith('--')) || null;

const BASE = process.env.VERIFY_API_BASE || 'http://localhost:3001/api';
const DB_HOST = process.env.DB_HOST || 'localhost';

// ---------------------------------------------------------------- guard rail
if (!ALLOW_WRITES) {
    console.error('❌ Script này TẠO USER đăng nhập được và XOÁ dữ liệu.');
    console.error(`   DB đích: ${process.env.DB_NAME || 'vcm_xddd'} @ ${DB_HOST}`);
    console.error('   Nếu đúng là DB local của bạn, chạy lại kèm cờ --allow-writes');
    process.exit(1);
}
if (!['localhost', '127.0.0.1', '::1'].includes(DB_HOST)) {
    console.error(`❌ Từ chối chạy: DB_HOST=${DB_HOST} không phải DB local.`);
    process.exit(1);
}

const pool = new Pool({
    host: DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME || 'vcm_xddd',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
});

// ------------------------------------------------------------------- helpers
const PWD = 'test1234';
const PREFIX = 'VERIFY-';
const USERS = [
    { id: 'u_vc_edit', email: 'vc-edit@vcm.local', contracts: 'EDIT' },
    { id: 'u_vc_view', email: 'vc-view@vcm.local', contracts: 'VIEW' },
    { id: 'u_vc_none', email: 'vc-none@vcm.local', contracts: 'NO_ACCESS' },
    { id: 'u_vc_lock', email: 'vc-lock@vcm.local', contracts: 'EDIT' }, // bị đổi role=NO_ACCESS ở nhóm 1.9
    { id: 'u_vc_proj', email: 'vc-proj@vcm.local', contracts: 'NO_ACCESS', projects: 'VIEW' },
    { id: 'u_vc_targ', email: 'vc-targ@vcm.local', contracts: 'NO_ACCESS', targets: 'VIEW' },
    { id: 'u_vc_biz', email: 'vc-biz@vcm.local', contracts: 'NO_ACCESS', business: 'VIEW' },
    { id: 'u_vc_admin', email: 'vc-admin@vcm.local', contracts: 'NO_ACCESS', role: 'ADMIN' }, // ADMIN bỏ qua cột module
];

let pass = 0, fail = 0, skipped = 0, currentGroup = '';

function group(id, label) {
    currentGroup = id;
    if (ONLY && !id.startsWith(ONLY)) return false;
    console.log(`\n[${id}] ${label}`);
    return true;
}

function check(name, ok, detail = '') {
    if (ONLY && !currentGroup.startsWith(ONLY)) { skipped++; return; }
    if (ok) { pass++; console.log(`  PASS  ${name}`); }
    else { fail++; console.log(`  FAIL  ${name}  ${detail}`); }
}

async function api(method, urlPath, { token, body } = {}) {
    const res = await fetch(BASE + urlPath, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let json = null;
    try { json = await res.json(); } catch { /* không phải JSON */ }
    return { status: res.status, body: json };
}

/** Sửa như UI: lấy `version` hiện hành từ danh sách rồi gửi kèm. */
async function editContract(token, id, body) {
    const list = await api('GET', '/contracts', { token });
    const version = list.body?.data?.find(c => c.id === id)?.version;
    return api('PUT', `/contracts/${id}`, { token, body: { version, ...body } });
}

async function upload(token, filename, mime, content) {
    const form = new FormData();
    form.append('files', new Blob([content], { type: mime }), filename);
    const res = await fetch(`${BASE}/contracts/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });
    let json = null;
    try { json = await res.json(); } catch { /* ignore */ }
    return { status: res.status, body: json };
}

async function login(email) {
    const r = await api('POST', '/auth/login', { body: { email, password: PWD } });
    if (!r.body?.token) throw new Error(`Login thất bại cho ${email}: ${JSON.stringify(r.body)}`);
    return r.body.token;
}

async function seedUsers() {
    const hash = crypto.createHash('sha256').update(PWD).digest('hex');
    for (const u of USERS) {
        await pool.query(
            `INSERT INTO users (id, email, password, name, role, contracts, projects, targets, business)
             VALUES ($1, $2, $3, 'Verify contracts', $4, $5, $6, $7, $8)
             ON CONFLICT (email) DO UPDATE
               SET password = EXCLUDED.password, role = EXCLUDED.role, contracts = EXCLUDED.contracts,
                   projects = EXCLUDED.projects, targets = EXCLUDED.targets, business = EXCLUDED.business`,
            [u.id, u.email, hash, u.role || 'EDIT', u.contracts, u.projects || 'NO_ACCESS', u.targets || 'NO_ACCESS', u.business || 'NO_ACCESS']
        );
    }
}

async function cleanup() {
    await pool.query('DELETE FROM projects WHERE code LIKE $1', [PREFIX + '%']);
    await pool.query('DELETE FROM contracts WHERE code LIKE $1', [PREFIX + '%']);
    await pool.query('DELETE FROM users WHERE email = ANY($1)', [USERS.map(u => u.email)]);
}

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'contracts');

// ---------------------------------------------------------------------- main
async function run() {
    await cleanup().catch(() => { });
    await seedUsers();

    const editor = await login(USERS[0].email);
    const viewer = await login(USERS[1].email);
    const nobody = await login(USERS[2].email);

    let r, db, contractId;
    const CODE = PREFIX + 'A1';

    // -------------------------------------------------------- 1.2 phân quyền
    group('1.2', 'Phân quyền theo module (trước đây không có kiểm tra nào)');

    r = await api('GET', '/contracts', { token: nobody });
    check('user contracts=NO_ACCESS GET -> 403', r.status === 403, `got ${r.status}`);

    r = await api('POST', '/contracts', {
        token: nobody,
        body: { code: PREFIX + 'X', name: 'X', provinceId: '1', startDate: '2030-01-01', endDate: '2030-02-01' },
    });
    check('user contracts=NO_ACCESS POST -> 403', r.status === 403, `got ${r.status}`);

    r = await api('GET', '/contracts', { token: viewer });
    check('user contracts=VIEW GET -> 200', r.status === 200 && r.body.success, `got ${r.status}`);

    r = await api('POST', '/contracts', {
        token: viewer,
        body: { code: PREFIX + 'V', name: 'V', provinceId: '1', startDate: '2030-01-01', endDate: '2030-02-01' },
    });
    check('user contracts=VIEW POST -> 403', r.status === 403, `got ${r.status}`);

    r = await api('GET', '/invoices', { token: nobody });
    check('invoices dùng chung quyền contracts -> 403', r.status === 403, `got ${r.status}`);

    r = await api('POST', '/contracts', {
        token: editor,
        body: { code: CODE, name: 'Hợp đồng verify', provinceId: '1', businessField: 'B2B', value: 1000, startDate: '2030-01-01', endDate: '2030-02-01' },
    });
    check('user contracts=EDIT POST -> 200', r.status === 200 && r.body.success, `got ${r.status} ${JSON.stringify(r.body)}`);
    contractId = r.body?.data?.id;

    if (!contractId) {
        db = await pool.query('SELECT id FROM contracts WHERE code = $1', [CODE]);
        contractId = db.rows[0]?.id;
    }

    // ------------------------------------------------------ 2.7 validate input
    group('2.7', 'Validate input');
    r = await api('POST', '/contracts', { token: editor, body: { name: 'thiếu code' } });
    check('thiếu code -> 400', r.status === 400, `got ${r.status}`);

    r = await api('POST', '/contracts', { token: editor, body: { code: PREFIX + 'B', name: '' } });
    check('name rỗng -> 400', r.status === 400, `got ${r.status}`);

    r = await api('POST', '/contracts', {
        token: editor,
        body: { code: PREFIX + 'C', name: 'C', startDate: '2030-05-01', endDate: '2030-01-01' },
    });
    check('startDate > endDate -> 400', r.status === 400, `got ${r.status}`);

    r = await api('POST', '/contracts', {
        token: editor,
        body: { code: PREFIX + 'D', name: 'D', value: -5 },
    });
    check('value âm -> 400', r.status === 400, `got ${r.status}`);

    r = await api('POST', '/contracts', {
        token: editor,
        body: { code: PREFIX + 'E', name: 'E', status: 'BANANA', startDate: '2030-01-01' },
    });
    // Gửi đủ startDate: thiếu nó thì 400 vì lý do khác và ca này không kiểm được gì.
    check('status không hợp lệ -> 400', r.status === 400 && /status/i.test(r.body?.error), `got ${r.status} ${r.body?.error}`);

    r = await api('POST', '/contracts', { token: editor, body: { code: CODE, name: 'trùng code', startDate: '2030-01-01' } });
    check('code trùng -> 409', r.status === 409, `got ${r.status}`);

    // ------------------------------------------------------------ 1.5 rowCount
    group('1.5', 'PUT/DELETE trên id không tồn tại');
    r = await api('PUT', '/contracts/khong-ton-tai', { token: editor, body: { name: 'X' } });
    check('PUT id không tồn tại -> 404 (trước đây trả success:true)', r.status === 404, `got ${r.status} ${JSON.stringify(r.body)}`);

    r = await api('DELETE', '/contracts/khong-ton-tai', { token: editor });
    check('DELETE id không tồn tại -> 404', r.status === 404, `got ${r.status}`);

    // ---------------------------------------------------------- 1.6 alias trùng
    group('1.6', 'Hai alias cùng trỏ một cột (PostgreSQL 42701)');
    r = await editContract(editor, contractId, { branchId: '2', provinceId: '3', name: 'Sau khi sửa' });
    check('gửi cả branchId lẫn provinceId -> không lỗi 42701', r.status === 200 && r.body.success,
        `got ${r.status} ${JSON.stringify(r.body)}`);
    db = await pool.query('SELECT branch_id, name FROM contracts WHERE id = $1', [contractId]);
    check('chỉ provinceId được áp dụng (branchId bị bỏ qua)',
        db.rows[0].branch_id === '3' && db.rows[0].name === 'Sau khi sửa',
        JSON.stringify(db.rows[0]));

    // ------------------------------------------------------------- 3.8 status
    group('3.8', 'Chuẩn hoá enum trạng thái');
    await editContract(editor, contractId, { status: 'INPROCESS' });
    db = await pool.query('SELECT status FROM contracts WHERE id = $1', [contractId]);
    check('INPROCESS được chuẩn hoá thành IN_PROGRESS', db.rows[0].status === 'IN_PROGRESS', db.rows[0].status);

    // -------------------------------------------------------------- 1.4 upload
    group('1.4', 'Lọc loại file upload');
    r = await upload(editor, 'evil.html', 'text/html', '<script>alert(1)</script>');
    check('upload .html -> 400', r.status === 400, `got ${r.status} ${JSON.stringify(r.body)}`);

    r = await upload(editor, 'evil.svg', 'image/svg+xml', '<svg onload="alert(1)"/>');
    check('upload .svg -> 400', r.status === 400, `got ${r.status}`);

    r = await upload(editor, 'ok.pdf', 'application/pdf', '%PDF-1.4 test');
    check('upload .pdf -> 200', r.status === 200 && r.body?.success, `got ${r.status} ${JSON.stringify(r.body)}`);
    const uploadedUrl = r.body?.data?.urls?.[0] || '';

    // ------------------------------------------------------- 1.3 error handling
    group('1.3', 'Error handling');
    r = await api('POST', '/invoices', { token: editor, body: { contractId: 'khong-ton-tai', value: 1 } });
    const leaks = JSON.stringify(r.body || '').match(/invoices|contracts|constraint|violates|pg_/i);
    check('lỗi không lộ chi tiết PostgreSQL', r.status >= 400 && !leaks,
        `status=${r.status} body=${JSON.stringify(r.body)}`);

    // ------------------------------------------------- 1.7 chống ghi đè bản cũ
    group('1.7', 'Người lưu sau không được ghi đè người lưu trước');
    const wait = ms => new Promise(r2 => setTimeout(r2, ms));
    const onDisk = url => fs.existsSync(path.join(UPLOAD_DIR, decodeURIComponent(path.basename(url))));
    const pdf = async name => (await upload(editor, name, 'application/pdf', '%PDF-1.4 test')).body?.data?.urls?.[0] || '';
    const row = async (table, id) => (await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];

    r = await api('GET', '/contracts', { token: editor });
    const staleContract = r.body.data.find(c => c.id === contractId);
    check('GET /contracts trả version', !!staleContract?.version, JSON.stringify(staleContract));

    const fileB = await pdf('cua-B.pdf');
    r = await editContract(editor, contractId, { valueBeforeTax: 2500, note: 'B ghi', fileUrls: fileB });
    check('B sửa với version đúng -> 200 và trả version mới',
        r.status === 200 && r.body.data?.version && r.body.data.version !== staleContract.version, JSON.stringify(r.body));
    const versionB = r.body.data?.version;

    r = await api('PUT', `/contracts/${contractId}`, {
        token: editor, body: { valueBeforeTax: 1000, note: '', fileUrls: '', version: staleContract.version },
    });
    check('A lưu từ bản cũ -> 409 STALE_RECORD', r.status === 409 && r.body.code === 'STALE_RECORD', `got ${r.status} ${JSON.stringify(r.body)}`);
    r = await api('PUT', `/contracts/${contractId}`, { token: editor, body: { note: 'không gửi version' } });
    check('thiếu version -> 409', r.status === 409, `got ${r.status}`);
    await wait(300);
    db = await row('contracts', contractId);
    check('dữ liệu và file của B còn nguyên',
        Number(db.value_before_tax) === 2500 && db.note === 'B ghi' && db.file_urls === fileB && onDisk(fileB), JSON.stringify(db));

    const race = await Promise.all([1, 2, 3, 4].map(n => api('PUT', `/contracts/${contractId}`, {
        token: editor, body: { note: `đua ${n}`, version: versionB },
    })));
    check('4 lượt lưu song song cùng version -> đúng 1 lượt được ghi',
        race.filter(x => x.status === 200).length === 1 && race.filter(x => x.status === 409).length === 3,
        race.map(x => x.status).join(','));

    // ------------------------------------------------- 1.8 hoá đơn
    group('1.8', 'Hoá đơn: gỡ file và chống ghi đè');
    const fileInv = await pdf('hoa-don.pdf');
    r = await api('POST', '/invoices', {
        token: editor,
        body: { contractId, invoiceNumber: 'HD-VERIFY-F', valueBeforeTax: 500, issuedDate: '2030-01-15', files: fileInv },
    });
    const invoiceId = r.body?.data?.id;
    r = await api('GET', `/contracts/${contractId}/invoices`, { token: editor });
    const inv = r.body.data.find(i => i.id === invoiceId);
    r = await api('GET', '/invoices', { token: editor });
    check('hai route GET hoá đơn trả cùng version',
        !!inv?.version && r.body.data.find(i => i.id === invoiceId)?.version === inv.version, inv?.version);

    r = await api('PUT', `/invoices/${invoiceId}`, { token: editor, body: { paidAmount: 100, version: inv.version } });
    check('sửa hoá đơn với version đúng -> 200', r.status === 200, `got ${r.status}`);
    const invVersion = r.body.data?.version;
    r = await api('PUT', `/invoices/${invoiceId}`, { token: editor, body: { files: '', version: inv.version } });
    await wait(300);
    check('gỡ file từ bản cũ -> 409, file còn nguyên', r.status === 409 && onDisk(fileInv), `got ${r.status}`);
    r = await api('PUT', `/invoices/${invoiceId}`, { token: editor, body: { files: '', version: invVersion } });
    await wait(300);
    db = await row('invoices', invoiceId);
    check('gỡ file cuối cùng -> DB trống và file bị xoá khỏi đĩa',
        r.status === 200 && db.files === '' && !onDisk(fileInv) && Number(db.payment) === 100, JSON.stringify(db));

    // ------------------------------------------------- 1.9 khoá tài khoản, file, dashboard
    group('1.9', 'Khoá tài khoản, link file đính kèm, số liệu hợp đồng trên Dashboard');
    const ORIGIN = BASE.replace(/\/api$/, '');
    const link = (token, url) => api('POST', '/files/link', { token, body: { url } });
    const open = async p => (await fetch(ORIGIN + p)).status;

    const locked = await login('vc-lock@vcm.local');
    const beforeLock = (await api('GET', '/contracts', { token: locked })).status;
    await pool.query("UPDATE users SET role = 'NO_ACCESS' WHERE email = 'vc-lock@vcm.local'");
    const afterLock = [];
    for (const p of ['/contracts', '/invoices', '/dashboard/stats', '/notifications', '/presence']) {
        afterLock.push((await api('GET', p, { token: locked })).status);
    }
    check('role=NO_ACCESS dù contracts=EDIT: token cũ -> 401 ở mọi route',
        beforeLock === 200 && afterLock.every(s => s === 401), `${beforeLock} -> ${afterLock}`);
    r = await api('POST', '/auth/login', { body: { email: 'vc-lock@vcm.local', password: PWD } });
    check('tài khoản bị khoá không đăng nhập được', !r.body.success && !r.body.token, 'đăng nhập vẫn thành công');

    const projUser = await login('vc-proj@vcm.local');
    const secret = await pdf('Hợp đồng mật.pdf');
    const oldProjFile = await pdf('file dự án cũ.pdf');
    await editContract(editor, contractId, { fileUrls: secret });
    await pool.query('INSERT INTO projects (id, code, name, file_urls) VALUES ($1, $2, $3, $4)',
        ['vc_p1', PREFIX + 'P1', 'verify', `${oldProjFile}\n${secret}`]);

    check('mở file không có vé -> 401', await open(secret) === 401);
    const links = {};
    for (const [who, token] of Object.entries({ editor, viewer, nobody, locked, projUser })) links[who] = (await link(token, secret)).status;
    check('xin link file hợp đồng: EDIT/VIEW 200, không có quyền 403, bị khoá 401',
        links.editor === 200 && links.viewer === 200 && links.nobody === 403 && links.locked === 401, JSON.stringify(links));
    check('dán link file hợp đồng vào dự án không làm người khác đọc được', links.projUser === 403, `got ${links.projUser}`);

    // Cùng file đó nhưng viết URL theo cách mã hoá khác, dán vào dự án bằng đúng cách viết ấy
    const variants = [secret.replace(/%[0-9A-F]{2}/g, x => x.toLowerCase()), decodeURIComponent(secret), secret.replace('contracts/1', 'contracts/%31')];
    await pool.query("UPDATE projects SET file_urls = $1 WHERE id = 'vc_p1'", [[oldProjFile, ...variants].join('\n')]);
    const byVariant = [];
    for (const v of variants) byVariant.push((await link(projUser, v)).status);
    check('đổi cách mã hoá URL cũng không vòng qua được', byVariant.every(s => s === 403), String(byVariant));

    const good = (await link(viewer, secret)).body.data.url;
    const ticket = good.split('?')[1];
    r = await fetch(ORIGIN + good);
    check('link có vé mở được, đúng tên gốc và hiện trực tiếp', r.status === 200
        && r.headers.get('content-disposition').startsWith('inline')
        && r.headers.get('content-disposition').includes(encodeURIComponent('Hợp đồng mật.pdf')), r.headers.get('content-disposition'));
    const projLink = await link(projUser, oldProjFile);
    check('file dự án cũ nằm ở uploads/contracts: người có quyền Dự án mở được',
        projLink.status === 200 && await open(projLink.body.data.url) === 200, `got ${projLink.status}`);
    const secretName = secret.split('/').pop();
    const projTicket = projLink.body?.data?.url.split('?')[1];
    const abuse = [];
    for (const p of [`${secret}?${projTicket}`, `/uploads/projects/..%2fcontracts%2f${secretName}?${projTicket}`,
        `${secret}?ticket=${viewer}`, `${good}x`, `${oldProjFile}?${ticket}`]) abuse.push(await open(p));
    const asLogin = (await api('GET', '/contracts', { token: ticket.replace('ticket=', '') })).status;
    check('vé của file khác, vé sửa, token đăng nhập làm vé, vé làm token -> 401',
        abuse.every(s => s === 401) && asLogin === 401, `${abuse} ${asLogin}`);
    const badUrls = [];
    for (const u of [`/uploads/projects/..%2fcontracts%2f${secretName}`, '/uploads/../.env', '/uploads/contracts/..', '', null]) {
        badUrls.push((await link(editor, u)).status);
    }
    check('xin link với đường dẫn lạ -> 400', badUrls.every(s => s === 400), String(badUrls));

    const targUser = await login('vc-targ@vcm.local');
    const stats = async token => (await api('GET', '/dashboard/stats?targetDate=2030-01-15', { token })).body.data;
    // Mỗi quyền mở đúng phần của nó; so NGUYÊN danh sách trường nên thêm trường mới mà quên gắn quyền là FAIL.
    const FIELDS = {
        contracts: ['kpi.nguonViec', 'kpi.doanhThu', 'kpi.thuTien', 'nguonViecTrend', 'doanhThuTrend',
            'branchBreakdown', 'businessStructure', 'totalContracts', 'totalValue'],
        projects: ['kpi.duAn', 'projectExecution'],
        business: ['pipelineData', 'pipelineDataB2C'],
    };
    const fieldsOf = d => [...Object.keys(d.kpi).map(k => `kpi.${k}`),
        ...Object.keys(d).filter(k => !['kpi', 'VERSION', 'hiddenModules'].includes(k))].sort().join();
    const adminUser = await login('vc-admin@vcm.local');
    const bizUser = await login('vc-biz@vcm.local');
    // admin đi đầu và đi cuối: nạp cache chung trước, rồi xác nhận cache không bị cắt theo người xem sau
    for (const [who, token, modules] of [
        ['ADMIN', adminUser, ['contracts', 'projects', 'business']],
        ['chỉ Hợp đồng', viewer, ['contracts']],
        ['chỉ Dự án', projUser, ['projects']],
        ['chỉ Kinh doanh', bizUser, ['business']],
        ['chỉ Chỉ tiêu', targUser, []],
        ['không quyền nào', nobody, []],
        ['ADMIN xem lại', adminUser, ['contracts', 'projects', 'business']],
    ]) {
        const d = await stats(token);
        const hiddenExpected = Object.keys(FIELDS).filter(m => !modules.includes(m)).join();
        const got = fieldsOf(d);
        check(`Dashboard - ${who}: chỉ nhận đúng phần được xem`,
            got === modules.flatMap(m => FIELDS[m]).sort().join() && (d.hiddenModules || []).join() === hiddenExpected,
            `hidden=${d.hiddenModules} got=${got}`);
    }
    const perf = [];
    for (const token of [nobody, viewer, targUser]) {
        for (const p of ['general', 'branch']) perf.push((await api('GET', `/dashboard/${p}-performance?year=2030`, { token })).status);
    }
    check('số thực hiện của trang Chỉ tiêu theo quyền targets', perf.join() === '403,403,403,403,200,200', perf.join());
    fs.unlinkSync(path.join(UPLOAD_DIR, decodeURIComponent(path.basename(oldProjFile))));

    // ------------------------------------------------- 2.8 dọn file khi xoá
    group('2.8', 'Xoá hợp đồng thì dọn cả file và hoá đơn');
    await editContract(editor, contractId, { fileUrls: uploadedUrl });
    r = await api('POST', '/invoices', {
        token: editor,
        body: { contractId, invoiceNumber: 'HD-VERIFY-1', value: 500, paidAmount: 200, issuedDate: '2030-01-15' },
    });
    check('tạo hoá đơn cho hợp đồng -> 200', r.status === 200 && r.body.success, `got ${r.status} ${JSON.stringify(r.body)}`);

    const diskName = path.basename(uploadedUrl);
    const diskPath = path.join(UPLOAD_DIR, diskName);
    check('file .pdf có thật trên đĩa trước khi xoá', diskName && fs.existsSync(diskPath), diskPath);

    r = await api('DELETE', `/contracts/${contractId}`, { token: editor });
    check('xoá hợp đồng -> 200', r.status === 200 && r.body.success, `got ${r.status}`);

    db = await pool.query('SELECT count(*) FROM invoices WHERE contract_id = $1', [contractId]);
    check('hoá đơn bị cascade', db.rows[0].count === '0', `còn ${db.rows[0].count}`);

    // fs.unlink chạy bất đồng bộ trong route -> chờ một nhịp
    await new Promise(r2 => setTimeout(r2, 300));
    check('file upload bị dọn khỏi đĩa (trước đây mồ côi vĩnh viễn)',
        !diskName || !fs.existsSync(diskPath), diskPath);
}

run()
    .then(async () => {
        await cleanup();
        await pool.end();
        const filter = ONLY ? ` (lọc nhóm "${ONLY}", bỏ qua ${skipped})` : '';
        console.log(`\n===== ${pass} passed, ${fail} failed${filter} =====`);
        process.exit(fail ? 1 : 0);
    })
    .catch(async (e) => {
        console.error('\nLỖI:', e.message);
        await cleanup().catch(() => { });
        await pool.end().catch(() => { });
        process.exit(1);
    });
