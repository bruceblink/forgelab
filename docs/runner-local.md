# 本地 runner 验收

在仓库根目录执行：

cd runner/stub
go test ./...
printf '{"run_id":"r1","experiment":"go-errgroup-cancellation","revision":"v1","timeout_ms":60000}
' | go run .

预期输出包含 queued 和 succeeded 两个事件。该 stub 只验证协议边界，不执行实验代码，也不提供生产隔离能力。
