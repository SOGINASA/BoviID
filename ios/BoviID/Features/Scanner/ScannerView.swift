import AVFoundation
import SwiftUI

/// Camera scan of an ear tag (barcode with ИНЖ) or a printout QR; or the number typed by hand.
/// ИНЖ and inventory numbers are found in the phone's copy of the register, so this works
/// offline; a printout QR is checked on the server.
struct ScannerView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var onFound: (String) -> Void

    @State private var manual = ""
    @State private var error: String?
    @State private var busy = false
    @State private var cameraState = AVCaptureDevice.authorizationStatus(for: .video)

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                camera
                    .frame(maxWidth: .infinity)
                    .frame(height: 320)
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .overlay(RoundedRectangle(cornerRadius: 20).stroke(Theme.gold.opacity(0.6), lineWidth: 1))
                HStack(spacing: 10) {
                    TextField(t("Инв. № или ИНЖ"), text: $manual)
                        .font(Theme.mono(17))
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .submitLabel(.search)
                        .onSubmit { Task { await resolve(manual) } }
                        .fieldStyle()
                    Button(t("Найти")) { Task { await resolve(manual) } }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                        .disabled(manual.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                }
                if busy { ProgressView() }
                if let error {
                    Text(error).font(.subheadline).foregroundStyle(Theme.danger).frame(maxWidth: .infinity, alignment: .leading)
                }
                Spacer()
            }
            .padding(20)
            .background(Theme.bg)
            .navigationTitle(t("Сканировать бирку"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(t("Закрыть")) { dismiss() } } }
            .task {
                if cameraState == .notDetermined {
                    _ = await AVCaptureDevice.requestAccess(for: .video)
                    cameraState = AVCaptureDevice.authorizationStatus(for: .video)
                }
            }
        }
    }

    @ViewBuilder private var camera: some View {
        if cameraState == .authorized, AVCaptureDevice.default(for: .video) != nil {
            CameraScanner { code in Task { await resolve(code) } }
                .overlay { ScanFrame() }
        } else {
            ZStack {
                Theme.sunken
                VStack(spacing: 10) {
                    Image(systemName: "camera").font(.system(size: 34)).foregroundStyle(Theme.muted)
                    Text(cameraState == .denied ? t("Нет доступа к камере. Разрешите его в Настройках или введите номер.")
                                                : t("Камера недоступна. Введите номер вручную."))
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
            }
        }
    }

    private func resolve(_ code: String) async {
        let c = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !c.isEmpty, !busy else { return }
        busy = true
        defer { busy = false }
        switch await store.resolveScan(c) {
        case .success(let id):
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onFound(id)
        case .failure(let e):
            error = e.status == 404 ? "\(t("Не найдено")): \(c)" : t(e.message)
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
    }
}

/// Viewfinder corners with a sweeping line — shows where to hold the tag.
struct ScanFrame: View {
    @State private var sweep = false
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(.white.opacity(0.95), style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [26, 400]))
                .frame(width: 240, height: 156)
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(.white.opacity(0.35), lineWidth: 1)
                .frame(width: 240, height: 156)
            if !reduce {
                LinearGradient(colors: [.clear, Theme.gold.opacity(0.9), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: 220, height: 2)
                    .shadow(color: Theme.gold, radius: 6)
                    .offset(y: sweep ? 66 : -66)
                    .onAppear { withAnimation(.easeInOut(duration: 1.6).repeatForever(autoreverses: true)) { sweep = true } }
            }
            Text(t("Наведите на бирку или QR"))
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(.black.opacity(0.45), in: Capsule())
                .offset(y: 110)
        }
        .allowsHitTesting(false)
    }
}

/// AVFoundation preview that reports the first QR / barcode it reads.
struct CameraScanner: UIViewControllerRepresentable {
    var onCode: (String) -> Void

    func makeUIViewController(context: Context) -> ScannerController {
        let c = ScannerController()
        c.onCode = onCode
        return c
    }

    func updateUIViewController(_ vc: ScannerController, context: Context) {}

    final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        var onCode: ((String) -> Void)?
        private let session = AVCaptureSession()
        private var preview: AVCaptureVideoPreviewLayer?
        private var last: (String, Date)?

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            guard let device = AVCaptureDevice.default(for: .video),
                  let input = try? AVCaptureDeviceInput(device: device),
                  session.canAddInput(input) else { return }
            session.addInput(input)
            let out = AVCaptureMetadataOutput()
            guard session.canAddOutput(out) else { return }
            session.addOutput(out)
            out.setMetadataObjectsDelegate(self, queue: .main)
            out.metadataObjectTypes = [.qr, .code128, .code39, .ean13, .ean8, .dataMatrix, .pdf417]
                .filter { out.availableMetadataObjectTypes.contains($0) }
            let p = AVCaptureVideoPreviewLayer(session: session)
            p.videoGravity = .resizeAspectFill
            view.layer.addSublayer(p)
            preview = p
        }

        override func viewDidLayoutSubviews() {
            super.viewDidLayoutSubviews()
            preview?.frame = view.bounds
        }

        override func viewWillAppear(_ animated: Bool) {
            super.viewWillAppear(animated)
            let s = session
            DispatchQueue.global(qos: .userInitiated).async { s.startRunning() }
        }

        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            session.stopRunning()
        }

        func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
            guard let code = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
            // the same code stays in frame: report it once every 3 seconds
            if let l = last, l.0 == code, Date().timeIntervalSince(l.1) < 3 { return }
            last = (code, Date())
            onCode?(code)
        }
    }
}
