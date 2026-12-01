// script.js (Firebase版)
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js";
import {
    getAuth, onAuthStateChanged, signInWithEmailAndPassword,
    createUserWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js";
import {
    getFirestore, collection, doc, addDoc, getDocs, deleteDoc, updateDoc,
    query, where, writeBatch
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js?v=3";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let currentCustomerId = null;
let currentTab = 'sale';

// データの保存場所: users/{ユーザーID}/customers, users/{ユーザーID}/mishuData
const userCol = (name) => collection(db, "users", currentUser.uid, name);
const userDoc = (name, id) => doc(db, "users", currentUser.uid, name, id);

function handleError(e) {
    console.error(e);
    alert("通信エラーが発生しました。ネットワークを確認してもう一度お試しください。");
}

// ---------- ログイン / 新規登録 / ログアウト ----------
function authErrorMessage(e) {
    switch (e.code) {
        case 'auth/invalid-email': return 'メールアドレスの形式が正しくありません。';
        case 'auth/missing-password': return 'パスワードを入力してください。';
        case 'auth/weak-password': return 'パスワードは6文字以上にしてください。';
        case 'auth/email-already-in-use': return 'このメールアドレスは既に登録されています。';
        case 'auth/invalid-credential':
        case 'auth/user-not-found':
        case 'auth/wrong-password': return 'メールアドレスまたはパスワードが違います。';
        case 'auth/too-many-requests': return '試行回数が多すぎます。しばらくしてからお試しください。';
        case 'auth/network-request-failed': return '通信エラーです。ネットワークを確認してください。';
        case 'auth/admin-restricted-operation': return '現在、新規登録は受け付けていません。';
        default: return 'エラーが発生しました（' + e.code + '）';
    }
}

function setAuthError(msg, id = 'auth-error') {
    document.getElementById(id).innerText = msg;
}

// ログイン画面・新規登録画面の入力内容とエラー表示を空にする
function clearAuthForms() {
    ['login-email', 'login-password', 'signup-email', 'signup-password', 'signup-password2']
        .forEach(id => { document.getElementById(id).value = ''; });
    setAuthError('', 'auth-error');
    setAuthError('', 'signup-error');
}

function showSignupPage() {
    clearAuthForms();
    showPage('signup-page');
}

function showLoginPage() {
    clearAuthForms();
    showPage('login-page');
}

async function doLogin() {
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    setAuthError('');
    try {
        await signInWithEmailAndPassword(auth, email, password);
        document.getElementById('login-password').value = '';
    } catch (e) {
        setAuthError(authErrorMessage(e));
    }
}

async function doSignup() {
    const email = document.getElementById('signup-email').value.trim();
    const password = document.getElementById('signup-password').value;
    const password2 = document.getElementById('signup-password2').value;
    setAuthError('', 'signup-error');

    if (!email) return setAuthError('メールアドレスを入力してください。', 'signup-error');
    if (!password) return setAuthError('パスワードを入力してください。', 'signup-error');
    if (password !== password2) return setAuthError('パスワードが一致しません。', 'signup-error');

    try {
        // 同じメールアドレスが既に登録されている場合は auth/email-already-in-use で登録できない
        await createUserWithEmailAndPassword(auth, email, password);
        // 登録に成功すると自動でログインされ、顧客リスト画面に移動する
    } catch (e) {
        setAuthError(authErrorMessage(e), 'signup-error');
    }
}

function doLogout() {
    if (!confirm("ログアウトしますか？")) return;
    signOut(auth);
}

// ログイン状態が変わったとき（起動時も呼ばれる）
onAuthStateChanged(auth, (user) => {
    currentUser = user;
    currentCustomerId = null;
    if (user) {
        clearAuthForms();
        showPage('index-page');
        renderCustomerList();
    } else {
        // ログアウト後は入力欄を空にしてログイン画面へ
        document.getElementById('customer-list').innerHTML = '';
        clearAuthForms();
        showPage('login-page');
    }
});

// 起動時に表示月を今月にしておく
(function initMonth() {
    const now = new Date();
    document.getElementById('view-month').value =
        now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, '0');
    updateMonthLabel();
})();

// ---------- 表示月の操作 ----------
function updateMonthLabel() {
    const value = document.getElementById('view-month').value; // "YYYY-MM"
    if (!value) return;
    const [y, m] = value.split('-');
    document.getElementById('month-label').innerText = `${y}年${parseInt(m)}月`;
}

// 中央の枠を押したときにカレンダー（月選択）を開く
function openMonthPicker() {
    const input = document.getElementById('view-month');
    try {
        if (typeof input.showPicker === 'function') {
            input.showPicker();
        } else {
            input.focus();
        }
    } catch (e) {
        input.focus();
    }
}

// ◀ / ▶ で前月・翌月へ
function changeMonth(delta) {
    const input = document.getElementById('view-month');
    const [y, m] = input.value.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    input.value = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0');
    updateMonthLabel();
    renderMishuList();
}

// カレンダーで月を選んだとき
function onMonthInputChange() {
    const input = document.getElementById('view-month');
    if (!input.value) { // 「消去」などで空になった場合は今月に戻す
        const now = new Date();
        input.value = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, '0');
    }
    updateMonthLabel();
    renderMishuList();
}

// ---------- 画面切り替え ----------
function showPage(pageId) {
    const loading = document.getElementById('loading');
    if (loading) loading.style.display = 'none';
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById(pageId).classList.add('active');
    window.scrollTo(0, 0);
}

function showIndex() {
    currentCustomerId = null;
    showPage('index-page');
}

function showDetail(id, name) {
    currentCustomerId = id;
    document.querySelectorAll('.customer-title').forEach(el => el.innerText = name + " 様");
    renderMishuList();
    showPage('detail-page');
}

function showDetailPage() {
    renderMishuList();
    showPage('detail-page');
}

function showListPage() {
    renderMishuList();
    showPage('list-page');
}

// ---------- タブ ----------
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(`tab-${tab}`).classList.add('active');
    renderMishuList();
}

// ---------- 顧客 ----------
async function renderCustomerList() {
    try {
        const snap = await getDocs(userCol("customers"));
        const customers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        customers.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

        const list = document.getElementById('customer-list');
        list.innerHTML = '';
        customers.forEach(customer => {
            const div = document.createElement('div');
            div.className = 'list-item';

            const nameBtn = document.createElement('button');
            nameBtn.className = 'customer-btn';
            nameBtn.textContent = customer.name;
            nameBtn.addEventListener('click', () => showDetail(customer.id, customer.name));

            const delBtn = document.createElement('button');
            delBtn.className = 'delete-btn';
            delBtn.textContent = '削除';
            delBtn.addEventListener('click', () => deleteCustomer(customer.id));

            div.appendChild(nameBtn);
            div.appendChild(delBtn);
            list.appendChild(div);
        });
    } catch (e) { handleError(e); }
}

async function addCustomer() {
    const input = document.getElementById('new-customer-name');
    const name = input.value.trim();
    if (!name) return;
    try {
        await addDoc(userCol("customers"), { name, createdAt: Date.now() });
        input.value = '';
        renderCustomerList();
    } catch (e) { handleError(e); }
}

async function deleteCustomer(id) {
    if (!confirm("本当に削除してもいいですか？\n全データが消去されます。")) return;
    try {
        const snap = await getDocs(query(userCol("mishuData"), where("customerId", "==", id)));
        const refs = snap.docs.map(d => d.ref);
        for (let i = 0; i < refs.length; i += 400) {
            const batch = writeBatch(db);
            refs.slice(i, i + 400).forEach(r => batch.delete(r));
            await batch.commit();
        }
        await deleteDoc(userDoc("customers", id));
        renderCustomerList();
    } catch (e) { handleError(e); }
}

// ---------- 未収データ ----------
async function addMishuData() {
    const date = document.getElementById('mishu-date').value;
    const type = document.getElementById('mishu-type').value;
    const amount = parseInt(document.getElementById('mishu-amount').value);

    if (!date || isNaN(amount)) return alert("正しく入力してください");

    try {
        await addDoc(userCol("mishuData"), {
            customerId: currentCustomerId,
            date: date,
            type: type,
            amount: amount,
            checked: (type === 'collect') // 回収として登録した場合は最初からチェックありにする
        });
        document.getElementById('mishu-amount').value = '';
        await renderMishuList(); // 登録画面のサマリーも更新される
        alert("登録しました");
    } catch (e) { handleError(e); }
}

async function renderMishuList() {
    if (currentCustomerId === null) return;
    const customerId = currentCustomerId;
    const selectedMonth = document.getElementById('view-month').value;

    let records;
    try {
        const snap = await getDocs(query(userCol("mishuData"), where("customerId", "==", customerId)));
        records = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) { return handleError(e); }

    if (customerId !== currentCustomerId) return; // 取得中に顧客が切り替わった場合は無視

    records.sort((a, b) => a.date.localeCompare(b.date));

    const tbody = document.getElementById('mishu-table-body');
    tbody.innerHTML = '';

    let totalSale = 0;
    let totalCollect = 0;

    records.forEach(data => {
        if (data.type === 'sale') {
            totalSale += data.amount;
            if (data.checked) totalCollect += data.amount;
        } else if (data.type === 'collect') {
            totalCollect += data.amount;
        }

        const isForSaleTab = (data.type === 'sale' && !data.checked);
        const isForCollectTab = (data.type === 'collect' || (data.type === 'sale' && data.checked));

        if (data.date.startsWith(selectedMonth)) {
            if ((currentTab === 'sale' && isForSaleTab) || (currentTab === 'collect' && isForCollectTab)) {
                const tr = document.createElement('tr');
                if (data.checked) tr.className = 'row-checked';
                tr.innerHTML = `
                    <td><input type="checkbox" ${data.checked ? 'checked' : ''} onchange="toggleCheck('${data.id}', this.checked)"></td>
                    <td>${data.date}</td>
                    <td>¥${data.amount.toLocaleString()}</td>
                    <td><button class="delete-btn" onclick="deleteMishuRecord('${data.id}')">削除</button></td>
                `;
                tbody.appendChild(tr);
            }
        }
    });

    const balance = totalSale - totalCollect;
    const setAll = (cls, text) =>
        document.querySelectorAll('.' + cls).forEach(el => el.innerText = text);
    setAll('total-sale', `¥${totalSale.toLocaleString()}`);
    setAll('total-collect', `¥${totalCollect.toLocaleString()}`);
    setAll('total-balance', `¥${(balance < 0 ? 0 : balance).toLocaleString()}`);
}

async function toggleCheck(id, isChecked) {
    try {
        await updateDoc(userDoc("mishuData", id), { checked: isChecked });
        renderMishuList();
    } catch (e) { handleError(e); }
}

async function deleteMishuRecord(id) {
    if (!confirm("このデータを削除しますか？")) return;
    try {
        await deleteDoc(userDoc("mishuData", id));
        renderMishuList();
    } catch (e) { handleError(e); }
}

// HTMLの onclick="..." から呼べるように公開
Object.assign(window, {
    doLogin, doSignup, doLogout, showSignupPage, showLoginPage,
    showIndex, showDetailPage, showListPage,
    addCustomer, addMishuData, switchTab,
    changeMonth, openMonthPicker, onMonthInputChange,
    toggleCheck, deleteMishuRecord
});
