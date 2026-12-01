'use strict';

const form = document.getElementById('login');
const button = form.querySelector('button');
const feedback = document.getElementById('feedback');
const openWorkspace = () => window.location.replace('/workspace.html');

async function restoreSession() {
  try {
    const response = await fetch('/api/me', {cache: 'no-store'});
    if (response.ok && (await response.json()).user) openWorkspace();
  } catch {
    // The sign-in form remains available when a session check fails.
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  button.disabled = true;
  feedback.hidden = true;
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(Object.fromEntries(new FormData(form)))
    });
    const result = await response.json();
    if (response.ok && result.user) {
      openWorkspace();
      return;
    }
    feedback.textContent = result.error || 'Sign-in failed. Please try again.';
    form.elements.password.select();
  } catch {
    feedback.textContent = 'Could not reach the permit service. Please try again.';
  }
  feedback.hidden = false;
  button.disabled = false;
});

restoreSession();
