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
                // Try to extract FPS from video metadata
                this.fps = this.extractFPSFromMetadata();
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

    extractFPSFromMetadata() {
        // Try to get FPS from video metadata
        if (this.video.videoTracks && this.video.videoTracks[0]) {
            const track = this.video.videoTracks[0];
            if (track.frameRate && track.frameRate > 0) {
                console.log(`FPS detected from metadata: ${track.frameRate}`);
                return track.frameRate;
            }
        }

        // Fallback to 30 FPS
        console.log('FPS not found in metadata, using fallback: 30fps');
        return 30;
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

        // Zoom elements
        this.zoomSelect = document.getElementById('zoomSelect');
        this.videoContainer = this.videoElement.closest('.video-container');
        this.canvasContainer = this.canvas.closest('.video-container');

        // Zoom state
        this.currentZoom = 1;
        this.isDragging = false;
        this.dragStart = { x: 0, y: 0 };
        this.dragOffset = { x: 0, y: 0 };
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

        // Zoom controls
        this.zoomSelect.addEventListener('change', (e) => {
            this.setZoom(parseFloat(e.target.value));
        });

        // Drag functionality for zoomed elements
        this.setupDragListeners();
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

    setZoom(zoomLevel) {
        this.currentZoom = zoomLevel;

        // Reset drag offset when zoom changes
        this.dragOffset = { x: 0, y: 0 };

        // Apply zoom to both containers
        this.applyZoomToContainer(this.videoContainer, this.videoElement, zoomLevel);
        this.applyZoomToContainer(this.canvasContainer, this.canvas, zoomLevel);

        // Apply synchronized transform to both elements
        if (zoomLevel > 1) {
            this.applySynchronizedTransform();
        }
    }

    getElementNaturalSize(element) {
        if (element.videoWidth && element.videoHeight) {
            return { width: element.videoWidth, height: element.videoHeight };
        }
        if (element.width && element.height) {
            return { width: element.width, height: element.height };
        }
        // Fallback to container size if element dimensions not available
        const container = element.closest('.video-container');
        const rect = container.getBoundingClientRect();
        return { width: rect.width - 16, height: rect.height - 16 };
    }

    applyZoomToContainer(container, element, zoomLevel) {
        if (zoomLevel === 1) {
            // Reset to normal state
            container.classList.remove('zoomed');
            element.style.transform = 'translate(0, 0) scale(1)';
            element.style.cursor = 'default';
            element.style.position = 'static';
        } else {
            // Apply zoom
            container.classList.add('zoomed');
            element.style.position = 'absolute';
            element.style.top = '50%';
            element.style.left = '50%';
            element.style.cursor = 'grab';
        }
    }

    setupDragListeners() {
        // Video element drag
        this.videoElement.addEventListener('mousedown', (e) => this.startDrag(e, this.videoElement));
        this.videoElement.addEventListener('mousemove', (e) => this.drag(e, this.videoElement));
        this.videoElement.addEventListener('mouseup', () => this.endDrag());
        this.videoElement.addEventListener('mouseleave', () => this.endDrag());

        // Canvas element drag
        this.canvas.addEventListener('mousedown', (e) => this.startDrag(e, this.canvas));
        this.canvas.addEventListener('mousemove', (e) => this.drag(e, this.canvas));
        this.canvas.addEventListener('mouseup', () => this.endDrag());
        this.canvas.addEventListener('mouseleave', () => this.endDrag());

        // Prevent context menu on right click
        this.videoElement.addEventListener('contextmenu', (e) => e.preventDefault());
        this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    startDrag(e, element) {
        if (this.currentZoom <= 1) return;

        e.preventDefault();
        this.isDragging = true;
        this.dragStart = { x: e.clientX, y: e.clientY };
        element.style.cursor = 'grabbing';

        // Disable transitions on both elements for instant movement
        this.videoElement.style.transition = 'none';
        this.canvas.style.transition = 'none';
    }

    drag(e, element) {
        if (!this.isDragging || this.currentZoom <= 1) return;

        e.preventDefault();

        const deltaX = e.clientX - this.dragStart.x;
        const deltaY = e.clientY - this.dragStart.y;

        this.dragOffset.x += deltaX;
        this.dragOffset.y += deltaY;

        // Calculate constraints based on both elements
        const videoContainer = this.videoContainer;
        const canvasContainer = this.canvasContainer;

        // Get constraints for both containers
        const videoConstraints = this.calculateDragConstraints(videoContainer, this.videoElement);
        const canvasConstraints = this.calculateDragConstraints(canvasContainer, this.canvas);

        // Use the most restrictive constraints (smallest max values)
        const maxX = Math.min(videoConstraints.maxX, canvasConstraints.maxX);
        const maxY = Math.min(videoConstraints.maxY, canvasConstraints.maxY);

        // Constrain the drag offset
        this.dragOffset.x = Math.max(-maxX, Math.min(maxX, this.dragOffset.x));
        this.dragOffset.y = Math.max(-maxY, Math.min(maxY, this.dragOffset.y));

        // Apply the same transform to both elements
        this.applySynchronizedTransform();

        this.dragStart = { x: e.clientX, y: e.clientY };
    }

    calculateDragConstraints(container, element) {
        const containerRect = container.getBoundingClientRect();

        // Get the natural size of the element (before zoom)
        const naturalSize = this.getElementNaturalSize(element);
        const naturalWidth = naturalSize.width;
        const naturalHeight = naturalSize.height;

        // Calculate the scaled dimensions
        const scaledWidth = naturalWidth * this.currentZoom;
        const scaledHeight = naturalHeight * this.currentZoom;

        // Calculate container dimensions (accounting for padding)
        const containerWidth = containerRect.width - 16; // 8px padding on each side
        const containerHeight = containerRect.height - 16; // 8px padding on each side

        // Calculate maximum drag distances
        const maxX = Math.max(0, (scaledWidth - containerWidth) / 2);
        const maxY = Math.max(0, (scaledHeight - containerHeight) / 2);

        return { maxX, maxY };
    }

    applySynchronizedTransform() {
        const transform = `translate(calc(-50% + ${this.dragOffset.x}px), calc(-50% + ${this.dragOffset.y}px)) scale(${this.currentZoom})`;

        // Apply the same transform to both elements
        this.videoElement.style.transform = transform;
        this.canvas.style.transform = transform;
    }

    endDrag() {
        if (this.isDragging) {
            this.isDragging = false;
            this.videoElement.style.cursor = this.currentZoom > 1 ? 'grab' : 'default';
            this.canvas.style.cursor = this.currentZoom > 1 ? 'grab' : 'default';

            // Keep transitions disabled for instant movement
            this.videoElement.style.transition = 'none';
            this.canvas.style.transition = 'none';
        }
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new VideoFrameStepperApp();
});
