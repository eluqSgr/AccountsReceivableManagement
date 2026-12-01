// script.js
let db;
let currentCustomerId = null;
let currentTab = 'sale';

const request = indexedDB.open("MishuManagementDB", 2);

request.onupgradeneeded = (event) => {
    db = event.target.result;
    if (!db.objectStoreNames.contains("customers")) {
        db.createObjectStore("customers", { keyPath: "id", autoIncrement: true });
    }
    if (!db.objectStoreNames.contains("mishuData")) {
        const mishuStore = db.createObjectStore("mishuData", { keyPath: "id", autoIncrement: true });
        mishuStore.createIndex("customerId", "customerId", { unique: false });
    }
};

request.onsuccess = (event) => {
    db = event.target.result;
    const now = new Date();
    const monthStr = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, '0');
    document.getElementById('view-month').value = monthStr;
    updateMonthLabel();
    renderCustomerList();
};

// ---------- 表示月の操作 ----------
function updateMonthLabel() {
    const value = document.getElementById('view-month').value; // "YYYY-MM"
    if (!value) return;
    const [y, m] = value.split('-');
    document.getElementById('month-label').innerText = `${y}年${parseInt(m)}月`;
}

// 中央の枠を押したときにカレンダー（月選択）を開く
// （PCのブラウザは入力欄の中央を押しても開かないため、showPicker()で明示的に開く）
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
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById(pageId).classList.add('active');
    window.scrollTo(0, 0);
}

// 顧客リスト画面へ
function showIndex() {
    currentCustomerId = null;
    showPage('index-page');
}

// 登録画面へ（顧客を選択したとき／表示画面から戻るとき）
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

// 表示画面へ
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
function renderCustomerList() {
    const store = db.transaction("customers", "readonly").objectStore("customers");
    store.getAll().onsuccess = (e) => {
        const list = document.getElementById('customer-list');
        list.innerHTML = '';
        e.target.result.forEach(customer => {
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
    };
}

function addCustomer() {
    const input = document.getElementById('new-customer-name');
    const name = input.value.trim();
    if (!name) return;
    const tx = db.transaction("customers", "readwrite");
    tx.objectStore("customers").add({ name });
    tx.oncomplete = () => { input.value = ''; renderCustomerList(); };
}

function deleteCustomer(id) {
    if (!confirm("本当に削除してもいいですか？\n全データが消去されます。")) return;
    const tx = db.transaction(["customers", "mishuData"], "readwrite");
    tx.objectStore("customers").delete(id);
    const index = tx.objectStore("mishuData").index("customerId");
    index.openCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) { cursor.delete(); cursor.continue(); }
    };
    tx.oncomplete = renderCustomerList;
}

// ---------- 未収データ ----------
function addMishuData() {
    const date = document.getElementById('mishu-date').value;
    const type = document.getElementById('mishu-type').value;
    const amount = parseInt(document.getElementById('mishu-amount').value);

    if (!date || isNaN(amount)) return alert("正しく入力してください");

    const tx = db.transaction("mishuData", "readwrite");
    tx.objectStore("mishuData").add({
        customerId: currentCustomerId,
        date: date,
        type: type,
        amount: amount,
        checked: (type === 'collect') // 回収として登録した場合は最初からチェックありにする
    });
    tx.oncomplete = () => {
        document.getElementById('mishu-amount').value = '';
        renderMishuList(); // 登録画面のサマリーも更新される
        alert("登録しました");
    };
}

function renderMishuList() {
    if (currentCustomerId === null) return;
    const selectedMonth = document.getElementById('view-month').value;
    const tx = db.transaction("mishuData", "readonly");
    const index = tx.objectStore("mishuData").index("customerId");
    const req = index.getAll(IDBKeyRange.only(currentCustomerId));

    req.onsuccess = () => {
        const tbody = document.getElementById('mishu-table-body');
        tbody.innerHTML = '';

        let totalSale = 0;
        let totalCollect = 0;

        req.result.forEach(data => {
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
                        <td><input type="checkbox" ${data.checked ? 'checked' : ''} onchange="toggleCheck(${data.id}, this.checked)"></td>
                        <td>${data.date}</td>
                        <td>¥${data.amount.toLocaleString()}</td>
                        <td><button class="delete-btn" onclick="deleteMishuRecord(${data.id})">削除</button></td>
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
    };
}

function toggleCheck(id, isChecked) {
    const tx = db.transaction("mishuData", "readwrite");
    const store = tx.objectStore("mishuData");
    store.get(id).onsuccess = (e) => {
        const data = e.target.result;
        data.checked = isChecked;
        store.put(data);
    };
    tx.oncomplete = renderMishuList;
}

function deleteMishuRecord(id) {
    if (!confirm("このデータを削除しますか？")) return;
    const tx = db.transaction("mishuData", "readwrite");
    tx.objectStore("mishuData").delete(id);
    tx.oncomplete = renderMishuList;
}
