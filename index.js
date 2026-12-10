const overview = document.getElementById('overview');
const transactions = document.getElementById('transactions');
const analytics = document.getElementById('analytics');

function switcheroo(id){
    document.querySelectorAll('.content-box').forEach(el => el.classList.add('hidden'));
    document.getElementById(id).classList.remove('hidden');
}