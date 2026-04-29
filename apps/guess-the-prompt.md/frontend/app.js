async function loadHealthStatus() {
  const statusEl = document.getElementById("health-status");

  try {
    const response = await fetch("/api/health");
    if (!response.ok) {
      throw new Error("Health check failed");
    }

    const data = await response.json();
    statusEl.textContent = `OK (env: ${data.env})`;
  } catch (error) {
    statusEl.textContent = "Unavailable";
    console.error(error);
  }
}

loadHealthStatus();

