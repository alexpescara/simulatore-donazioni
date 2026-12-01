Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
const $ = selector => document.querySelector(selector);
let csrfToken = '';
let votesPage = 1;
let proposalsPage = 1;

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Richiesta non riuscita (${response.status}).`);
  if (data.csrfToken) csrfToken = data.csrfToken;
  return data;
}

async function loadCsrf() {
  const data = await request('/api/admin/csrf');
  csrfToken = data.token;
}

function showStatus(message, isError = false) {
  const status = $('#status');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

async function refresh() {
  const data = await request('/api/admin/overview');
  $('#loginPanel').hidden = true;
  $('#dashboard').hidden = false;
  $('#adminIdentity').textContent = `Accesso come ${$('#loginForm [name=email]').value}`;
  const analytics = data.analytics;
  const number = value => new Intl.NumberFormat('it-IT').format(value);
  $('#analyticsSummary').textContent = `Ultimi ${analytics.periodDays} giorni: ${number(analytics.uniqueVisitors)} browser unici; ${number(analytics.convertedVisitors)} convertiti (${number(analytics.conversionRate)}%). Partecipazioni: ${number(analytics.participationVisitors)} browser (${number(analytics.participationEvents)} invii); proposte: ${number(analytics.proposalVisitors)} browser (${number(analytics.proposalEvents)} invii).`;
  $('#analyticsNote').textContent = 'La conversione totale conta una sola volta ogni browser che ha effettuato almeno una partecipazione o proposta; le categorie possono sovrapporsi. Un browser non equivale necessariamente a una persona.';
  const campaign = data.campaign;
  const ends = campaign.closes_at ? new Date(campaign.closes_at).toLocaleString('it-IT') : 'non ancora avviata';
  $('#campaignSummary').textContent = `Stato: ${campaign.status}. Scadenza: ${ends}. Partecipazioni: ${data.participationCount}.`;
  $('#startButton').disabled = campaign.status !== 'draft';
  $('#closeButton').disabled = campaign.status !== 'active';
  const proposals = $('#proposals');
  proposals.replaceChildren();
  if (!data.proposals.length) {
    const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'Nessuna proposta in attesa.'; proposals.append(empty);
  }
  for (const proposal of data.proposals) {
    const row = document.createElement('div'); row.className = 'proposal';
    const label = document.createElement('span');
    const amount = proposal.amount == null ? 'senza importo' : `€ ${new Intl.NumberFormat('it-IT').format(proposal.amount)} virtuali, conteggiati se approvata`;
    label.textContent = `${proposal.name} · ${amount} · ${new Date(proposal.created_at).toLocaleString('it-IT')}`;
    const actions = document.createElement('div'); actions.className = 'proposal-actions';
    for (const [decision, title] of [['approve', 'Approva'], ['reject', 'Rifiuta']]) {
      const button = document.createElement('button'); button.textContent = title;
      button.className = decision === 'reject' ? 'danger' : '';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await request(`/api/admin/proposals/${proposal.id}/${decision}`, { method: 'POST', body: '{}' }); showStatus('Proposta aggiornata.'); await refresh(); }
        catch (error) { showStatus(error.message, true); button.disabled = false; }
      });
      actions.append(button);
    }
    row.append(label, actions); proposals.append(row);
  }
  const results = $('#results'); results.replaceChildren();
  if (campaign.status !== 'closed') { results.textContent = 'I totali restano nascosti fino alla chiusura.'; }
  else if (!data.results.recipients.length) { results.textContent = 'Nessuna partecipazione conteggiata.'; }
  else {
    for (const item of data.results.recipients) {
      const line = document.createElement('div'); line.className = 'result-line';
      const name = document.createElement('span'); name.textContent = item.name_it;
      const value = document.createElement('strong'); value.textContent = `€ ${new Intl.NumberFormat('it-IT').format(item.total)}`;
      line.append(name, value); results.append(line);
    }
  }
  const donationSummary = $('#donationSummary'); donationSummary.replaceChildren();
  const activeVotes=data.donationSummary.reduce((sum,item)=>sum+Number(item.count),0), activeTotal=data.donationSummary.reduce((sum,item)=>sum+Number(item.total),0);
  const grandTotal=document.createElement('p'); grandTotal.textContent=`Totale attivo: € ${number(activeTotal)} · ${number(activeVotes)} partecipazioni`;
  donationSummary.append(grandTotal);
  if (!data.donationSummary.length) donationSummary.append(document.createTextNode('Nessuna partecipazione attiva.'));
  else for (const item of data.donationSummary) {
    const line=document.createElement('div'); line.className='result-line';
    const name=document.createElement('span'); name.textContent=`${item.name_it} · ${number(item.count)} partecipazioni`;
    const total=document.createElement('strong'); total.textContent=`€ ${number(item.total)}`;
    line.append(name,total); donationSummary.append(line);
  }
  const proposalSummary = $('#proposalSummary'); proposalSummary.replaceChildren();
  for (const status of ['pending','approved','rejected']) {
    const item=data.proposalSummary.find(row=>row.status===status);
    const line=document.createElement('div'); line.className='result-line';
    const name=document.createElement('span'); name.textContent=`Proposte ${({pending:'in attesa',approved:'approvate',rejected:'rifiutate'})[status]} · ${number(item?.count||0)}`;
    const total=document.createElement('strong'); total.textContent=`€ ${number(item?.total||0)}`;
    line.append(name,total); proposalSummary.append(line);
  }
  await Promise.all([loadVoteRecords(),loadProposalRecords()]);
}

function makeButton(label, className, handler) {
  const button=document.createElement('button'); button.textContent=label; if(className) button.className=className;
  button.addEventListener('click',handler); return button;
}
function setPager(prefix,data,pageSetter) {
  $(`#${prefix}Page`).textContent=`Pagina ${data.page} di ${data.totalPages}`;
  $(`#${prefix}Prev`).disabled=data.page<=1; $(`#${prefix}Next`).disabled=data.page>=data.totalPages;
}
async function loadVoteRecords() {
  const data=await request(`/api/admin/votes?page=${votesPage}`), root=$('#voteRecords'); root.replaceChildren();
  $('#votesCount').textContent=`${new Intl.NumberFormat('it-IT').format(data.total)} record, inclusi quelli annullati.`; setPager('votes',data);
  for(const item of data.items) {
    const row=document.createElement('div'); row.className=`record${item.invalidated_at?' invalidated':''}`;
    const fields=document.createElement('div'); fields.className='record-fields';
    const meta=document.createElement('span'); meta.textContent=`#${item.id} · ${new Date(item.created_at).toLocaleString('it-IT')}`; fields.append(meta);
    if(item.invalidated_at) { const status=document.createElement('span'); status.className='record-status'; status.textContent=`Annullata il ${new Date(item.invalidated_at).toLocaleString('it-IT')} da ${item.invalidated_by}`; fields.append(status); }
    const recipient=document.createElement('select'); recipient.setAttribute('aria-label','Destinatario');
    for(const optionData of data.recipients) { const option=document.createElement('option'); option.value=optionData.id; option.textContent=optionData.name_it; option.selected=optionData.id===item.recipient_id; recipient.append(option); }
    const amount=document.createElement('input'); amount.type='number'; amount.min='1'; amount.max='200'; amount.step='1'; amount.value=item.amount; amount.setAttribute('aria-label','Importo');
    fields.append(recipient,amount);
    const actions=document.createElement('div'); actions.className='record-actions';
    const save=makeButton('Salva','',async()=>{try{await request(`/api/admin/votes/${item.id}`,{method:'PATCH',body:JSON.stringify({recipientId:recipient.value,amount:Number(amount.value)})});showStatus('Partecipazione aggiornata.');await refresh();}catch(error){showStatus(error.message,true);}});
    const invalidate=makeButton('Annulla','danger',async()=>{if(!window.confirm('Annullare questa partecipazione? Rimarrà nello storico, ma sarà esclusa dai risultati.'))return;try{await request(`/api/admin/votes/${item.id}`,{method:'DELETE'});showStatus('Partecipazione annullata.');await refresh();}catch(error){showStatus(error.message,true);}});
    save.disabled=invalidate.disabled=Boolean(item.invalidated_at); actions.append(save,invalidate); row.append(fields,actions); root.append(row);
  }
}
async function loadProposalRecords() {
  const data=await request(`/api/admin/proposals?page=${proposalsPage}`), root=$('#proposalRecords'); root.replaceChildren();
  $('#proposalsCount').textContent=`${new Intl.NumberFormat('it-IT').format(data.total)} proposte, incluse quelle annullate.`; setPager('proposals',data);
  for(const item of data.items) {
    const row=document.createElement('div'); row.className=`record${item.invalidated_at?' invalidated':''}`;
    const fields=document.createElement('div'); fields.className='record-fields';
    const meta=document.createElement('span'); meta.textContent=`${new Date(item.created_at).toLocaleString('it-IT')} · ${{pending:'in attesa',approved:'approvata',rejected:'rifiutata'}[item.status]}`; fields.append(meta);
    if(item.invalidated_at) {const status=document.createElement('span');status.className='record-status';status.textContent=`Annullata il ${new Date(item.invalidated_at).toLocaleString('it-IT')} da ${item.invalidated_by}`;fields.append(status);}
    const name=document.createElement('input');name.type='text';name.maxLength=100;name.value=item.name;name.setAttribute('aria-label','Nome proposto');
    const amount=document.createElement('input');amount.type='number';amount.min='1';amount.max='200';amount.step='1';amount.value=item.amount??'';amount.placeholder='Nessun importo';amount.setAttribute('aria-label','Importo proposto');fields.append(name,amount);
    const actions=document.createElement('div');actions.className='record-actions';
    const save=makeButton('Salva','',async()=>{try{await request(`/api/admin/proposals/${item.id}`,{method:'PATCH',body:JSON.stringify({name:name.value,amount:amount.value===''?null:Number(amount.value)})});showStatus('Proposta aggiornata.');await refresh();}catch(error){showStatus(error.message,true);}});
    const invalidate=makeButton('Annulla','danger',async()=>{if(!window.confirm('Annullare questa proposta? Rimarrà nello storico; se approvata, sarà annullata anche la partecipazione generata.'))return;try{await request(`/api/admin/proposals/${item.id}`,{method:'DELETE'});showStatus('Proposta annullata.');await refresh();}catch(error){showStatus(error.message,true);}});
    save.disabled=invalidate.disabled=Boolean(item.invalidated_at);actions.append(save,invalidate);row.append(fields,actions);root.append(row);
  }
}

$('#votesPrev').addEventListener('click',async()=>{votesPage=Math.max(1,votesPage-1);await loadVoteRecords().catch(error=>showStatus(error.message,true));});
$('#votesNext').addEventListener('click',async()=>{votesPage++;await loadVoteRecords().catch(error=>showStatus(error.message,true));});
$('#proposalsPrev').addEventListener('click',async()=>{proposalsPage=Math.max(1,proposalsPage-1);await loadProposalRecords().catch(error=>showStatus(error.message,true));});
$('#proposalsNext').addEventListener('click',async()=>{proposalsPage++;await loadProposalRecords().catch(error=>showStatus(error.message,true));});

$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    await request('/api/admin/login', { method: 'POST', body: JSON.stringify({ email: form.get('email'), password: form.get('password') }) });
    await refresh(); showStatus('Accesso effettuato.');
  } catch (error) { showStatus(error.message, true); }
});

$('#startButton').addEventListener('click', async () => {
  try { await request('/api/admin/campaign/start', { method: 'POST', body: JSON.stringify({ durationDays: Number($('#duration').value) }) }); showStatus('Campagna avviata.'); await refresh(); }
  catch (error) { showStatus(error.message, true); }
});

$('#closeButton').addEventListener('click', async () => {
  if (!window.confirm('Chiudere la campagna? I risultati diventeranno visibili al pubblico.')) return;
  try { await request('/api/admin/campaign/close', { method: 'POST', body: '{}' }); showStatus('Campagna chiusa; i risultati sono ora pubblici.'); await refresh(); }
  catch (error) { showStatus(error.message, true); }
});

$('#logoutButton').addEventListener('click', async () => {
  try { await request('/api/admin/logout', { method: 'POST', body: '{}' }); window.location.reload(); }
  catch (error) { showStatus(error.message, true); }
});

try {
  await loadCsrf();
  const me = await request('/api/admin/me');
  $('#loginForm [name=email]').value = me.email;
  await refresh();
} catch {
  $('#loginPanel').hidden = false;
  $('#dashboard').hidden = true;
}

