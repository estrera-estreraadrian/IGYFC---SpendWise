import Chart from "chart.js/auto";

const overview = document.getElementById('overview');
const transactions = document.getElementById('transactions');
const analytics = document.getElementById('analytics');

function switcheroo(id){
    document.querySelectorAll('.content-box').forEach(el => el.classList.add('hidden'));
    document.getElementById(id).classList.remove('hidden');
}

export const lineOptions = {
    maintainAspectRatio: false,
    plugins: {
        legend: { align: 'end', labels: { usePointStyle: true, pointStyle: 'circle' } }
    },
    scales: {
        x: { position: 'top', grid: { display: false } },
        y: {
            min: 0,
            max: 100000,
            ticks: { stepSize: 50000, callback: v => v ? `₱${v / 1000}k` : '₱0' }
        }
    }
};

function sampleChart(){
    const line = (label, data, color) => ({
        label, data, borderColor: color, backgroundColor: color, tension: 0.3
    });

    new Chart(document.getElementById('finance'), {
        type: 'line',
        data: {
            labels: ['Nov 1–7', 'Nov 8–14', 'Nov 15–21', 'Nov 22–28', 'Nov 29–30'],
            datasets: [
                line('Income', [10000, 62000, 80000, 64000, null], '#3d8b63'),
                line('Expenses', [8000, 22000, 20000, 36000, null], '#e3a152')
            ]
        },
        options: lineOptions
    });
    new Chart(document.getElementById('finance-transaction'), {
        type: 'line',
        data: {
            labels: ['Nov 1–7', 'Nov 8–14', 'Nov 15–21', 'Nov 22–28', 'Nov 29–30'],
            datasets: [
                line('Income', [10000, 62000, 80000, 64000, null], '#3d8b63'),
                line('Expenses', [8000, 22000, 20000, 36000, null], '#e3a152')
            ]
        },
        options: lineOptions
    });
}

sampleChart()

document.getElementById('overview-button').addEventListener('click',()=>{
    switcheroo('overview');
})
document.getElementById('transactions-button').addEventListener('click',()=>{
    switcheroo('transactions');
})
document.getElementById('analytics-button').addEventListener('click',()=>{
    switcheroo('analytics');
})
document.getElementById('budgets-button').addEventListener('click',()=>{
    switcheroo('budgets');
})
document.getElementById('plan-button').addEventListener('click',()=>{
    switcheroo('plan');
})

function closeOverlays(){
    document.querySelectorAll('.overlay').forEach(el => el.classList.add('hidden'));
}

document.addEventListener('click', event => {
    const opener = event.target.closest('[data-open]');
    if (opener) {
        closeOverlays();
        document.getElementById(opener.dataset.open).classList.remove('hidden');
        return;
    }
    if (event.target.closest('.modal-close, .btn-cancel') || event.target.classList.contains('overlay')) {
        closeOverlays();
    }
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeOverlays();
});