import AVFoundation
import Capacitor
import CoreImage
import ImageIO
import UIKit

class MeterViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(MeterCamera())
    }
}

@objc(MeterCamera)
public final class MeterCamera: CAPPlugin, CAPBridgedPlugin, AVCaptureVideoDataOutputSampleBufferDelegate {
    public let identifier = "MeterCamera"
    public let jsName = "MeterCamera"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "com.noveler17.analogmeter.camera")
    private let context = CIContext(options: [.cacheIntermediates: false])
    private var active: String?
    private var session: AVCaptureSession?
    private var device: AVCaptureDevice?
    private var output: AVCaptureVideoDataOutput?
    private var latest: [String: Any]?
    private var lastTime = -Double.infinity

    public override func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(background),
            name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    @objc private func background() {
        queue.async { self.close() }
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let id = call.getString("session") else { call.reject("Missing session"); return }
        queue.async {
            self.close()
            self.active = id
            AVCaptureDevice.requestAccess(for: .video) { allowed in
                self.queue.async {
                    guard self.active == id else { call.reject("Stopped"); return }
                    guard allowed else {
                        self.close()
                        call.reject("Camera access denied", "DENIED")
                        return
                    }
                    self.connect(call)
                }
            }
        }
    }

    private func connect(_ call: CAPPluginCall) {
        let capture = AVCaptureSession()
        let video = AVCaptureVideoDataOutput()
        video.alwaysDiscardsLateVideoFrames = true
        video.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
              let input = try? AVCaptureDeviceInput(device: camera), capture.canAddInput(input) else {
            close()
            call.reject("Rear camera unavailable")
            return
        }
        capture.addInput(input)
        guard capture.canAddOutput(video) else {
            close()
            call.reject("Preview unavailable")
            return
        }
        capture.addOutput(video)
        if capture.canSetSessionPreset(.vga640x480) { capture.sessionPreset = .vga640x480 }
        if let connection = video.connection(with: .video), connection.isVideoOrientationSupported {
            connection.videoOrientation = .landscapeRight
        }
        session = capture
        output = video
        device = camera
        video.setSampleBufferDelegate(self, queue: queue)
        capture.startRunning()
        if capture.isRunning { call.resolve() }
        else { close(); call.reject("Camera unavailable") }
    }

    public func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                              from connection: AVCaptureConnection) {
        guard output === self.output, let camera = device,
              let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        guard time - lastTime >= 0.065 else { return }
        lastTime = time

        // Use sample EXIF when present. Otherwise read the active physical
        // camera before encoding, never a different lens or a saved preset.
        let attachments = CMCopyDictionaryOfAttachments(allocator: kCFAllocatorDefault,
            target: sampleBuffer, attachmentMode: kCMAttachmentMode_ShouldPropagate) as? [String: Any]
        let exif = attachments?[kCGImagePropertyExifDictionary as String] as? [String: Any]
        let iso = (exif?[kCGImagePropertyExifISOSpeedRatings as String] as? [NSNumber])?.first?.doubleValue
        let seconds = (exif?[kCGImagePropertyExifExposureTime as String] as? NSNumber)?.doubleValue
        let aperture = (exif?[kCGImagePropertyExifFNumber as String] as? NSNumber)?.doubleValue
        var frame: [String: Any] = [
            "iso": iso ?? Double(camera.iso),
            "seconds": seconds ?? camera.exposureDuration.seconds,
            "fNumber": aperture ?? Double(camera.lensAperture)
        ]
        let image = CIImage(cvPixelBuffer: pixels)
        guard let cg = context.createCGImage(image, from: image.extent),
              let jpeg = UIImage(cgImage: cg).jpegData(compressionQuality: 0.85) else { return }
        frame["jpeg"] = jpeg.base64EncodedString()
        latest = frame
    }

    @objc func read(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let orientation = self.bridge?.viewController?.view.window?.windowScene?.interfaceOrientation
            let degrees: Int
            switch orientation {
            case .landscapeRight: degrees = 0
            case .landscapeLeft: degrees = 180
            case .portraitUpsideDown: degrees = 270
            default: degrees = 90
            }
            self.queue.async {
                guard self.active != nil, self.active == call.getString("session") else {
                    call.reject("Stopped")
                    return
                }
                guard var frame = self.latest else { call.resolve([:]); return }
                self.latest = nil
                frame["rotation"] = degrees
                call.resolve(frame)
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        queue.async {
            if self.active == call.getString("session") { self.close() }
            call.resolve()
        }
    }

    private func close() {
        output?.setSampleBufferDelegate(nil, queue: nil)
        session?.stopRunning()
        latest = nil
        lastTime = -Double.infinity
        session = nil
        output = nil
        device = nil
        active = nil
    }
}
