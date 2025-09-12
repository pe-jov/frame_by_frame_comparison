class FrameStepper {
    constructor(canvas, bufferSize = 200) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.bufferSize = bufferSize;

        this.decoder = null;
        this.frameBuffer = []; // Store OffscreenCanvas objects
        this.currentFrameIndex = 0;
        this.totalFrames = 0;
        this.isReady = false;

        // Callbacks
        this.onReady = null;
        this.onFrameChange = null;
        this.onProgress = null;
        this.onError = null;
    }

    async loadVideo(file) {
        try {
            this.reset();
            this.setStatus('Loading video...');

            // Check WebCodecs support
            if (!window.VideoDecoder) {
                throw new Error('WebCodecs not supported in this browser');
            }

            // Create file reader for MP4Box
            const arrayBuffer = await this.fileToArrayBuffer(file);

            // Initialize MP4Box
            const mp4boxfile = MP4Box.createFile();
            mp4boxfile.onError = (e) => {
                console.error('MP4Box error:', e);
                this.handleError('Failed to parse MP4 file');
            };

            mp4boxfile.onReady = (info) => {
                this.handleMP4Ready(mp4boxfile, info);
            };

            mp4boxfile.onSamples = (id, user, samples) => {
                this.handleSamples(id, user, samples);
            };

            // Append buffer and start processing
            arrayBuffer.fileStart = 0;
            mp4boxfile.appendBuffer(arrayBuffer);
            mp4boxfile.flush();

        } catch (error) {
            console.error('Error loading video:', error);
            this.handleError(error.message);
        }
    }

    async fileToArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = (e) => reject(new Error('Failed to read file'));
            reader.readAsArrayBuffer(file);
        });
    }

    handleMP4Ready(mp4boxfile, info) {
        console.log('MP4 info:', info);
        this.setStatus('MP4 ready');

        // Find video track - use videoTracks array like in working code
        const track = info.videoTracks[0];
        if (!track) {
            this.handleError('No video track found in MP4 file');
            return;
        }

        this.totalFrames = track.nb_samples;
        this.setStatus(`Found video track with ${this.totalFrames} frames`);

        // Store references for later use
        this.videoTrackId = track.id;
        this.mp4boxfile = mp4boxfile;

        // Generate and emit an appropriate VideoDecoderConfig - exactly like working code
        const config = {
            // Browser doesn't support parsing full vp8 codec (eg: `vp08.00.41.08`),
            // they only support `vp8`.
            codec: track.codec.startsWith('vp08') ? 'vp8' : track.codec,
            codedHeight: track.video.height,
            codedWidth: track.video.width,
            description: this.getVideoDescription(track),
        };

        console.log('Decoder config:', config);

        this.decoder = new VideoDecoder({
            output: (frame) => this.onFrameDecoded(frame),
            error: (e) => {
                console.error('Decoder error:', e);
                this.handleError('Video decoder error: ' + e.message);
            }
        });

        try {
            this.decoder.configure(config);

            // Start demuxing - like working code, no sample limit
            mp4boxfile.setExtractionOptions(track.id);
            mp4boxfile.start();

            this.setStatus('Decoding frames...');
        } catch (error) {
            console.error('Decoder configuration error:', error);
            this.handleError('Failed to configure video decoder');
        }
    }

    handleSamples(track_id, ref, samples) {
        console.log(`Received ${samples.length} samples for track ${track_id}. Total buffered: ${this.frameBuffer.length}`);

        // Generate and emit an EncodedVideoChunk for each demuxed sample - exactly like working code
        for (const sample of samples) {
            // Stop processing if we've reached our buffer limit
            if (this.frameBuffer.length >= this.bufferSize) {
                console.log(`Reached buffer limit of ${this.bufferSize} frames, stopping decode`);
                break;
            }

            const chunk = new EncodedVideoChunk({
                type: sample.is_sync ? "key" : "delta",
                timestamp: 1e6 * sample.cts / sample.timescale,  // Convert to microseconds
                duration: 1e6 * sample.duration / sample.timescale,  // Convert to microseconds
                data: sample.data
            });

            try {
                this.decoder.decode(chunk);
            } catch (error) {
                console.error('Decode error:', error);
                this.handleError('Failed to decode video chunk');
                break;
            }
        }
    }

    onFrameDecoded(frame) {
        // Store frames as OffscreenCanvas objects
        if (this.frameBuffer.length < this.bufferSize) {
            // Create OffscreenCanvas and draw frame to it
            const offscreenCanvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
            const offscreenCtx = offscreenCanvas.getContext('2d');
            offscreenCtx.drawImage(frame, 0, 0);

            // Store the OffscreenCanvas
            this.frameBuffer.push(offscreenCanvas);

            // Close the VideoFrame to free memory
            frame.close();

            const progress = Math.min(100, (this.frameBuffer.length / this.bufferSize) * 100);
            this.setProgress(`Buffering frames: ${this.frameBuffer.length}/${this.bufferSize}`, progress);

            // Check if we're ready
            if (this.frameBuffer.length === this.bufferSize ||
                this.frameBuffer.length === this.totalFrames) {
                this.isReady = true;
                this.setStatus('Ready! Use arrow keys or buttons to navigate frames.');
                this.displayFrame(0);

                if (this.onReady) {
                    this.onReady();
                }
            }
        } else {
            // Close excess frames
            frame.close();
        }
    }

    displayFrame(index) {
        if (!this.isReady || index < 0 || index >= this.frameBuffer.length) {
            return false;
        }

        const offscreenCanvas = this.frameBuffer[index];

        // Resize canvas to match frame
        this.canvas.width = offscreenCanvas.width;
        this.canvas.height = offscreenCanvas.height;

        // Draw frame from OffscreenCanvas
        this.ctx.drawImage(offscreenCanvas, 0, 0);
        this.currentFrameIndex = index;

        if (this.onFrameChange) {
            this.onFrameChange(index + 1, this.frameBuffer.length);
        }

        return true;
    }

    nextFrame() {
        if (this.currentFrameIndex + 1 < this.frameBuffer.length) {
            return this.displayFrame(this.currentFrameIndex + 1);
        }
        return false;
    }

    previousFrame() {
        if (this.currentFrameIndex > 0) {
            return this.displayFrame(this.currentFrameIndex - 1);
        }
        return false;
    }

    goToFrame(index) {
        return this.displayFrame(index);
    }

    getCurrentFrame() {
        return this.currentFrameIndex;
    }

    getFrameCount() {
        return this.frameBuffer.length;
    }

    getTotalFrames() {
        return this.totalFrames;
    }

    isAtStart() {
        return this.currentFrameIndex === 0;
    }

    isAtEnd() {
        return this.currentFrameIndex === this.frameBuffer.length - 1;
    }

    reset() {
        // Clean up existing resources
        if (this.decoder && this.decoder.state !== 'closed') {
            this.decoder.close();
        }

        // Reset state
        this.decoder = null;
        this.frameBuffer = []; // Clear OffscreenCanvas buffer
        this.currentFrameIndex = 0;
        this.totalFrames = 0;
        this.isReady = false;

        // Clear canvas
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    setStatus(message) {
        console.log('Status:', message);
        if (this.onProgress) {
            this.onProgress(message, null);
        }
    }

    setProgress(message, percentage) {
        console.log('Progress:', message, percentage + '%');
        if (this.onProgress) {
            this.onProgress(message, percentage);
        }
    }

    handleError(message) {
        console.error('FrameStepper error:', message);
        if (this.onError) {
            this.onError(message);
        }
    }

    getVideoDescription(track) {
        try {
            // Get the appropriate `description` for a specific track. 
            // Assumes that the track is H.264, H.265, VP8, VP9, or AV1.
            const trak = this.mp4boxfile.getTrackById(track.id);
            for (const entry of trak.mdia.minf.stbl.stsd.entries) {
                const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
                if (box) {
                    const stream = new DataStream(undefined, 0, DataStream.BIG_ENDIAN);
                    box.write(stream);
                    return new Uint8Array(stream.buffer, 8);  // Remove the box header.
                }
            }
            throw new Error("avcC, hvcC, vpcC, or av1C box not found");
        } catch (error) {
            console.error('Error extracting video description:', error);
            return undefined;
        }
    }

    destroy() {
        this.reset();
    }
}
