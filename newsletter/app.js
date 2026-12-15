let count = 0;
const countEl = document.getElementById("count");
const render = () => { countEl.textContent = `Subscribers this visit: ${count}`; };
render();

document.getElementById("signup").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("email");
  const email = input.value.trim();
  const message = document.getElementById("message");
  if (!email) {
    message.textContent = "Please enter your email.";
    return;
  }
  count += 1;
  render();
  message.textContent = `Thanks, ${email}!`;
  input.value = "";
});
