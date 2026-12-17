const form = document.querySelector('form')
const output = document.querySelector('output')
form.addEventListener('submit', (event) => {
  event.preventDefault()
  const draft = Object.fromEntries(new FormData(form))
  const number = Number(draft.total.replace(/[^0-9.]/g, ''))
  if (!(number > 0) || !draft.vendor.trim() || !draft.rationale.trim()) {
    output.textContent = 'Check all three fields'
    return
  }
  draft.id = 'PO-142'
  draft.total = number
  localStorage.setItem('savedDraft', JSON.stringify(draft))
  output.textContent = 'Draft PO-142 saved · ' + draft.vendor + ' · $' + number.toFixed(2)
})
