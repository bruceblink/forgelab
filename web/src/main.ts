const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = [
  "<main style=\"max-width:760px;margin:4rem auto;font-family:system-ui;color:#172033\">",
  "<p style=\"letter-spacing:.08em;text-transform:uppercase;color:#52627a\">ForgeLab / Interactive Systems Lab</p>",
  "<h1>把系统工程变成可运行的实验。</h1>",
  "<p>通过故障注入、指标和复盘，训练 Go、Rust、Java 与 Elixir/OTP 的工程判断。</p>",
  "<section style=\"display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-top:2rem\">",
  "<article><strong>并发与取消</strong><p>观察 goroutine 泄漏和取消传播。</p></article>",
  "<article><strong>消息可靠性</strong><p>验证重试、幂等与提交时机。</p></article>",
  "<article><strong>故障恢复</strong><p>用可重复实验理解恢复边界。</p></article></section></main>"
].join("");
