const form = document.querySelector('form')
const slots = [...document.querySelectorAll('.slots button')]
let selected
for (const slot of slots)
  slot.onclick = () => {
    selected = slot.id
    for (const other of slots) other.setAttribute('aria-pressed', String(slot === other))
    document.querySelector('#picked').textContent = 'Selected: ' + slot.textContent
  }
form.onsubmit = (event) => {
  event.preventDefault()
  if (!selected) return
  const draft = { slot: selected, title: new FormData(form).get('title') }
  localStorage.setItem('agenda', JSON.stringify(draft))
  document.querySelector('output').textContent = 'Agenda saved · ' + selected
}
