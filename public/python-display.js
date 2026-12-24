// Python-server-only display behavior: keep the host controller QR visible.
document.body.classList.add("python-ui");
document.querySelector("#host-qr-placeholder").remove();
document.querySelector("#host-qr-private").classList.remove("hidden");
