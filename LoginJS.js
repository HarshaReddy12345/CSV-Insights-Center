// Replace these with values OR load from a config file
const VALID_USERNAME = "admin";
const VALID_PASSWORD = "12345";

const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const submitBtn = document.getElementById("submitBtn");
const errorMsg = document.getElementById("errorMsg");

// Enable button only if values exist
function toggleButton() {
  submitBtn.disabled = !(usernameInput.value && passwordInput.value);
}

usernameInput.addEventListener("input", toggleButton);
passwordInput.addEventListener("input", toggleButton);

document.getElementById("loginForm").addEventListener("submit", (e) => {
  e.preventDefault();

  if (
    usernameInput.value === VALID_USERNAME &&
    passwordInput.value === VALID_PASSWORD
  ) {
    localStorage.setItem("isLoggedIn", "true");
    window.location.href = "Dashboard.html"; // change to your home screen
  } else {
    errorMsg.innerText = "Invalid credentials. Please try again.";
    errorMsg.style.display = "block";
  }
});
