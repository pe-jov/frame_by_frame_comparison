// Naive video frame stepper using currentTime manipulation
class NaiveVideoStepper {
    constructor(videoElement) {
        this.video = videoElement;
        this.fps = 30; // Default FPS, will be updated when video loads
        this.currentFrame = 0;
        this.totalFrames = 0;
        this.isReady = false;

        // Callbacks
        this.onReady = null;
        this.onFrameChange = null;
    }

    async loadVideo(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            this.video.src = url;

            this.video.onloadedmetadata = () => {
                // Calculate FPS and total frames
                this.fps = 30; // Fallback FPS if not detectable
                this.totalFrames = Math.floor(this.video.duration * this.fps);
                this.currentFrame = 0;
                this.isReady = true;

                console.log(`Naive video loaded: ${this.video.duration}s, ${this.totalFrames} frames at ${this.fps} fps`);

                if (this.onReady) {
                    this.onReady();
                }
                resolve();
            };

            this.video.onerror = () => {
                reject(new Error('Failed to load video'));
            };
        });
    }

    goToFrame(frameNumber) {
        if (!this.isReady || frameNumber < 0 || frameNumber >= this.totalFrames) {
            return false;
        }

        this.currentFrame = frameNumber;
        this.video.currentTime = frameNumber / this.fps;

        if (this.onFrameChange) {
            this.onFrameChange(frameNumber + 1, this.totalFrames);
        }

        return true;
    }

    nextFrame() {
        return this.goToFrame(this.currentFrame + 1);
    }

    previousFrame() {
        return this.goToFrame(this.currentFrame - 1);
    }

    getCurrentFrame() {
        return this.currentFrame;
    }

    getFrameCount() {
        return this.totalFrames;
    }

    isAtStart() {
        return this.currentFrame === 0;
    }

    isAtEnd() {
        return this.currentFrame >= this.totalFrames - 1;
    }
}

// Main application logic
class VideoFrameStepperApp {
    constructor() {
        this.stepper = null;
        this.naiveStepper = null;
        this.initializeElements();
        this.setupEventListeners();
    }

    initializeElements() {
        // WebCodecs elements (existing)
        this.canvas = document.getElementById('frameCanvas');
        this.videoFileInput = document.getElementById('videoFile');
        this.prevBtn = document.getElementById('prevBtn');
        this.nextBtn = document.getElementById('nextBtn');
        this.frameInfo = document.getElementById('frameInfo');
        this.progress = document.getElementById('progress');

        // Naive video elements (new)
        this.videoElement = document.getElementById('videoElement');
        this.videoFrameOverlay = document.getElementById('videoFrameOverlay');
        this.videoTotalFrames = document.getElementById('videoTotalFrames');
        this.canvasFrameOverlay = document.getElementById('canvasFrameOverlay');
        this.canvasTotalFrames = document.getElementById('canvasTotalFrames');
    }

    setupEventListeners() {
        // File input change
        this.videoFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                this.loadVideo(file);
            }
        });

        // WebCodecs button controls (existing)
        this.prevBtn.addEventListener('click', () => {
            if (this.stepper) {
                this.stepper.previousFrame();
            }
        });

        this.nextBtn.addEventListener('click', () => {
            if (this.stepper) {
                this.stepper.nextFrame();
            }
        });


        // Keyboard controls (work on both methods)
        document.addEventListener('keydown', (e) => {
            // Only proceed if at least one method is ready
            const webCodecsReady = this.stepper && this.stepper.isReady;
            const naiveReady = this.naiveStepper && this.naiveStepper.isReady;

            if (!webCodecsReady && !naiveReady) return;

            switch (e.key) {
                case 'ArrowRight':
                    e.preventDefault();
                    if (webCodecsReady) this.stepper.nextFrame();
                    if (naiveReady) this.naiveStepper.nextFrame();
                    break;
                case 'ArrowLeft':
                    e.preventDefault();
                    if (webCodecsReady) this.stepper.previousFrame();
                    if (naiveReady) this.naiveStepper.previousFrame();
                    break;
                case 'Home':
                    e.preventDefault();
                    if (webCodecsReady) this.stepper.goToFrame(0);
                    if (naiveReady) this.naiveStepper.goToFrame(0);
                    break;
                case 'End':
                    e.preventDefault();
                    if (webCodecsReady) this.stepper.goToFrame(this.stepper.getFrameCount() - 1);
                    if (naiveReady) this.naiveStepper.goToFrame(this.naiveStepper.getFrameCount() - 1);
                    break;
            }
        });

        // Prevent default drag behavior on canvas
        this.canvas.addEventListener('dragover', (e) => e.preventDefault());
        this.canvas.addEventListener('drop', (e) => {
            e.preventDefault();
            const files = e.dataTransfer.files;
            if (files.length > 0 && files[0].type.startsWith('video/')) {
                this.videoFileInput.files = files;
                this.loadVideo(files[0]);
            }
        });
    }

    async loadVideo(file) {
        try {
            // Reset UI
            this.updateProgress('Loading video...', 0);
            this.updateControls(false);
            this.updateFrameOverlays(0, 0, 0, 0);

            // Create new stepper instances
            if (this.stepper) {
                this.stepper.destroy();
            }

            this.stepper = new FrameStepper(this.canvas);
            this.naiveStepper = new NaiveVideoStepper(this.videoElement);

            // Setup WebCodecs callbacks
            this.stepper.onReady = () => {
                this.updateControls(true);
                this.progress.style.display = 'none';
            };

            this.stepper.onFrameChange = (current, total) => {
                this.updateCanvasFrameOverlay(current, total);
                this.updateButtonStates();
            };

            this.stepper.onProgress = (message, percentage) => {
                this.updateProgress(message, percentage);
            };

            this.stepper.onError = (error) => {
                console.error('WebCodecs Error:', error);
                this.updateControls(false);
            };

            // Setup Naive Video callbacks
            this.naiveStepper.onReady = () => {
                console.log('Naive video stepper ready!');
            };

            this.naiveStepper.onFrameChange = (current, total) => {
                this.updateVideoFrameOverlay(current, total);
            };

            // Load both videos in parallel
            const promises = [
                this.stepper.loadVideo(file),
                this.naiveStepper.loadVideo(file)
            ];

            await Promise.all(promises);

        } catch (error) {
            console.error('Error in loadVideo:', error);
            this.updateControls(false);
        }
    }

    updateProgress(message, percentage) {
        if (percentage !== null) {
            this.progress.style.display = 'block';
            this.progress.innerHTML = `
                <div class="progress-bar">
                    <div class="progress-fill" style="width: ${percentage}%"></div>
                </div>
                <div class="progress-text">${Math.round(percentage)}%</div>
            `;
        }
    }

    updateControls(enabled) {
        this.prevBtn.disabled = !enabled;
        this.nextBtn.disabled = !enabled;
    }

    updateFrameOverlays(videoCurrent, videoTotal, canvasCurrent, canvasTotal) {
        this.updateVideoFrameOverlay(videoCurrent, videoTotal);
        this.updateCanvasFrameOverlay(canvasCurrent, canvasTotal);
    }

    updateVideoFrameOverlay(current, total) {
        this.videoFrameOverlay.textContent = current;
        this.videoTotalFrames.textContent = `(${total} frames)`;
    }

    updateCanvasFrameOverlay(current, total) {
        this.canvasFrameOverlay.textContent = current;
        this.canvasTotalFrames.textContent = `(${total} frames)`;
    }

    updateButtonStates() {
        if (!this.stepper) return;

        this.prevBtn.disabled = this.stepper.isAtStart();
        this.nextBtn.disabled = this.stepper.isAtEnd();
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new VideoFrameStepperApp();
});
