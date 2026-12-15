function myFunction() {
  var nav = document.getElementById("myTopnav");
  if (nav) nav.classList.toggle("responsive");
}

document.addEventListener("DOMContentLoaded", function () {
  var dropdown = document.querySelector(".topnav .dropdown");
  var toggle = dropdown && dropdown.querySelector(".dropdown-toggle");

  if (!dropdown || !toggle) return;

  toggle.addEventListener("click", function () {
    var isOpen = dropdown.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(isOpen));
  });

  document.addEventListener("click", function (event) {
    if (!dropdown.contains(event.target)) {
      dropdown.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      dropdown.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.focus();
    }
  });
});
