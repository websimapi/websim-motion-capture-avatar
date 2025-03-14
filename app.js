import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as tf from 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.13.0/dist/tf.min.js';
import * as poseDetection from 'https://cdn.jsdelivr.net/npm/@tensorflow-models/pose-detection@2.1.3/dist/pose-detection.js';

// DOM elements
const sceneContainer = document.getElementById('scene-container');
const webcamElement = document.getElementById('webcam');
const overlayCanvas = document.getElementById('overlay');
const loadingElement = document.getElementById('loading');
const errorElement = document.getElementById('error');
const errorMessageElement = document.getElementById('error-message');
const retryButton = document.getElementById('retry');
const toggleWebcamButton = document.getElementById('toggle-webcam');
const characterSelect = document.getElementById('character-select');
const environmentSelect = document.getElementById('environment-select');

// State variables
let scene, camera, renderer, controls;
let character, mixer;
let detector, model;
let webcamStream;
let isWebcamActive = true;
let animationFrameId;
let characterAnimations = {};
let currentEnvironment = 'studio';

// Character and environment options
const characters = {
    default: {
        modelUrl: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/SimpleSkin/glTF/SimpleSkin.gltf',
        scale: 1.0
    },
    robot: {
        modelUrl: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/RiggedFigure/glTF/RiggedFigure.gltf',
        scale: 1.2
    },
    alien: {
        modelUrl: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/BrainStem/glTF/BrainStem.gltf',
        scale: 0.05
    }
};

const environments = {
    studio: {
        background: new THREE.Color(0x111111),
        floorColor: 0x333333,
        lightColor: 0xffffff,
        lightIntensity: 1.0
    },
    forest: {
        background: new THREE.Color(0x113322),
        floorColor: 0x225533,
        lightColor: 0xffcc88,
        lightIntensity: 0.8
    },
    space: {
        background: new THREE.Color(0x000011),
        floorColor: 0x222244,
        lightColor: 0xaaaaff,
        lightIntensity: 0.5
    }
};

// Bone mapping between BlazePose and character rig
const poseToRigMapping = {
    // These need to be adjusted based on the actual character rig
    nose: 'head',
    left_shoulder: 'leftShoulder',
    right_shoulder: 'rightShoulder',
    left_elbow: 'leftElbow',
    right_elbow: 'rightElbow',
    left_wrist: 'leftWrist',
    right_wrist: 'rightWrist',
    left_hip: 'leftHip',
    right_hip: 'rightHip',
    left_knee: 'leftKnee',
    right_knee: 'rightKnee',
    left_ankle: 'leftAnkle',
    right_ankle: 'rightAnkle'
};

// Initialize the application
async function init() {
    try {
        // Hide error message if visible
        errorElement.style.display = 'none';
        
        // Show loading screen
        loadingElement.style.display = 'flex';

        // Wait for TensorFlow to be ready
        await tf.ready();
        
        // Create pose detector
        model = poseDetection.SupportedModels.BlazePose;
        const detectorConfig = {
            runtime: 'tfjs',
            modelType: 'full',   // Options: 'lite', 'full', 'heavy'
            enableSmoothing: true
        };
        detector = await poseDetection.createDetector(model, detectorConfig);
        
        // Setup webcam
        await setupWebcam();
        
        // Initialize Three.js scene
        initScene();
        
        // Load character model
        await loadCharacter(characterSelect.value);
        
        // Update environment
        updateEnvironment(environmentSelect.value);
        
        // Add event listeners
        setupEventListeners();
        
        // Start animation loop
        animate();
        
        // Hide loading screen
        loadingElement.style.display = 'none';
    } catch (error) {
        console.error('Initialization error:', error);
        showError('Failed to initialize the application: ' + error.message);
    }
}

// Set up webcam access
async function setupWebcam() {
    try {
        webcamStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: 640,
                height: 480,
                facingMode: 'user'
            }
        });
        
        webcamElement.srcObject = webcamStream;
        
        return new Promise((resolve) => {
            webcamElement.onloadedmetadata = () => {
                overlayCanvas.width = webcamElement.videoWidth;
                overlayCanvas.height = webcamElement.videoHeight;
                resolve();
            };
        });
    } catch (error) {
        console.error('Error accessing webcam:', error);
        throw new Error('Could not access webcam: ' + error.message);
    }
}

// Initialize Three.js scene
function initScene() {
    // Create scene
    scene = new THREE.Scene();
    
    // Create camera
    camera = new THREE.PerspectiveCamera(
        75, 
        window.innerWidth / window.innerHeight, 
        0.1, 
        1000
    );
    camera.position.set(0, 1.6, 3);
    
    // Create renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    sceneContainer.appendChild(renderer.domElement);
    
    // Add orbit controls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1, 0);
    controls.update();
    
    // Add lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(1, 2, 3);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    scene.add(directionalLight);
    
    // Add floor
    const floorGeometry = new THREE.PlaneGeometry(10, 10);
    const floorMaterial = new THREE.MeshStandardMaterial({ 
        color: 0x333333, 
        roughness: 0.8, 
        metalness: 0.2 
    });
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    
    // Handle window resize
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });
}

// Load character model
async function loadCharacter(characterType) {
    try {
        const characterConfig = characters[characterType];
        
        if (!characterConfig) {
            throw new Error(`Character type "${characterType}" not found`);
        }
        
        // Remove previous character if exists
        if (character) {
            scene.remove(character);
            character = null;
        }
        
        // Load the model
        const loader = new GLTFLoader();
        
        return new Promise((resolve, reject) => {
            loader.load(
                characterConfig.modelUrl,
                (gltf) => {
                    character = gltf.scene;
                    character.scale.setScalar(characterConfig.scale);
                    character.position.set(0, 0, 0);
                    character.traverse((node) => {
                        if (node.isMesh) {
                            node.castShadow = true;
                        }
                    });
                    scene.add(character);
                    
                    // Setup animation mixer if animations exist
                    if (gltf.animations && gltf.animations.length > 0) {
                        mixer = new THREE.AnimationMixer(character);
                        gltf.animations.forEach((clip) => {
                            characterAnimations[clip.name] = mixer.clipAction(clip);
                        });
                    }
                    
                    resolve();
                },
                (progress) => {
                    // Loading progress
                    console.log(`Loading character: ${Math.round(progress.loaded / progress.total * 100)}%`);
                },
                (error) => {
                    console.error('Error loading character:', error);
                    reject(error);
                }
            );
        });
    } catch (error) {
        console.error('Error loading character:', error);
        showError('Failed to load character model: ' + error.message);
        throw error;
    }
}

// Update environment
function updateEnvironment(environmentType) {
    try {
        const environmentConfig = environments[environmentType];
        
        if (!environmentConfig) {
            throw new Error(`Environment type "${environmentType}" not found`);
        }
        
        // Update scene background
        scene.background = environmentConfig.background;
        
        // Update floor color
        scene.children.forEach((child) => {
            if (child.isObject3D && child.isPlane) {
                child.material.color.setHex(environmentConfig.floorColor);
            }
        });
        
        // Update lights
        scene.children.forEach((child) => {
            if (child.isLight && !(child instanceof THREE.AmbientLight)) {
                child.color.setHex(environmentConfig.lightColor);
                child.intensity = environmentConfig.lightIntensity;
            }
        });
        
        currentEnvironment = environmentType;
    } catch (error) {
        console.error('Error updating environment:', error);
        showError('Failed to update environment: ' + error.message);
    }
}

// Setup event listeners
function setupEventListeners() {
    // Character selection
    characterSelect.addEventListener('change', async () => {
        try {
            loadingElement.style.display = 'flex';
            await loadCharacter(characterSelect.value);
            loadingElement.style.display = 'none';
        } catch (error) {
            console.error('Error changing character:', error);
            showError('Failed to change character: ' + error.message);
        }
    });
    
    // Environment selection
    environmentSelect.addEventListener('change', () => {
        updateEnvironment(environmentSelect.value);
    });
    
    // Toggle webcam
    toggleWebcamButton.addEventListener('click', () => {
        isWebcamActive = !isWebcamActive;
        const webcamContainer = document.getElementById('webcam-container');
        
        if (isWebcamActive) {
            webcamContainer.style.display = 'block';
            toggleWebcamButton.textContent = 'Hide Webcam';
        } else {
            webcamContainer.style.display = 'none';
            toggleWebcamButton.textContent = 'Show Webcam';
        }
    });
    
    // Retry button
    retryButton.addEventListener('click', () => {
        init();
    });
}

// Detect pose from webcam
async function detectPose() {
    if (!detector || !webcamElement.readyState === 4) {
        return null;
    }
    
    try {
        const poses = await detector.estimatePoses(webcamElement, {
            flipHorizontal: true
        });
        
        return poses && poses.length > 0 ? poses[0] : null;
    } catch (error) {
        console.error('Error detecting pose:', error);
        return null;
    }
}

// Draw skeleton on overlay canvas
function drawSkeleton(pose) {
    const ctx = overlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    
    if (!pose || !pose.keypoints) {
        return;
    }
    
    // Draw points
    ctx.fillStyle = '#00FF00';
    pose.keypoints.forEach((keypoint) => {
        if (keypoint.score > 0.3) {
            ctx.beginPath();
            ctx.arc(
                keypoint.x, 
                keypoint.y, 
                5, 
                0, 
                2 * Math.PI
            );
            ctx.fill();
        }
    });
    
    // Draw skeleton
    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = 2;
    
    // Define connections between keypoints
    const connections = [
        ['nose', 'left_eye'], ['nose', 'right_eye'],
        ['left_eye', 'left_ear'], ['right_eye', 'right_ear'],
        ['nose', 'left_shoulder'], ['nose', 'right_shoulder'],
        ['left_shoulder', 'right_shoulder'],
        ['left_shoulder', 'left_elbow'], ['right_shoulder', 'right_elbow'],
        ['left_elbow', 'left_wrist'], ['right_elbow', 'right_wrist'],
        ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
        ['left_hip', 'right_hip'],
        ['left_hip', 'left_knee'], ['right_hip', 'right_knee'],
        ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle']
    ];
    
    // Create a map of keypoints by name
    const keypointMap = {};
    pose.keypoints.forEach((keypoint) => {
        keypointMap[keypoint.name] = keypoint;
    });
    
    // Draw connections
    connections.forEach(([p1Name, p2Name]) => {
        const p1 = keypointMap[p1Name];
        const p2 = keypointMap[p2Name];
        
        if (p1 && p2 && p1.score > 0.3 && p2.score > 0.3) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
        }
    });
}

// Apply pose to character rig
function applyPoseToRig(pose) {
    if (!character || !pose || !pose.keypoints) {
        return;
    }
    
    // Create a map of keypoints by name
    const keypointMap = {};
    pose.keypoints.forEach((keypoint) => {
        keypointMap[keypoint.name] = keypoint;
    });
    
    // Find the character's skeleton
    character.traverse((node) => {
        if (node.isBone) {
            // Try to map pose keypoint to bone
            for (const [poseName, rigName] of Object.entries(poseToRigMapping)) {
                if (node.name.toLowerCase().includes(rigName.toLowerCase())) {
                    const keypoint = keypointMap[poseName];
                    
                    if (keypoint && keypoint.score > 0.3) {
                        // Here we need to convert 2D pose points to 3D rotations
                        // This is a simplified version and would need more advanced
                        // inverse kinematics for a production-ready app
                        
                        // Find the parent and child keypoints to calculate rotation
                        // This is highly dependent on the actual character rig
                        // and would need customization for specific models
                        
                        // Simple rotation example (not fully accurate)
                        if (node.name.includes('Shoulder')) {
                            // Arms rotation based on elbow position
                            const shoulderName = poseName;
                            const elbowName = poseName.replace('shoulder', 'elbow');
                            
                            const shoulder = keypointMap[shoulderName];
                            const elbow = keypointMap[elbowName];
                            
                            if (shoulder && elbow && shoulder.score > 0.3 && elbow.score > 0.3) {
                                // Calculate angle
                                const angle = Math.atan2(
                                    elbow.y - shoulder.y,
                                    elbow.x - shoulder.x
                                );
                                
                                // Adjust rotation (example - needs tuning for specific rig)
                                if (poseName.includes('left')) {
                                    node.rotation.z = angle - Math.PI / 2;
                                } else {
                                    node.rotation.z = -angle + Math.PI / 2;
                                }
                            }
                        }
                        
                        // Similar approach for other joints
                        // ...
                    }
                    
                    break;
                }
            }
        }
    });
}

// Animation loop
function animate() {
    animationFrameId = requestAnimationFrame(animate);
    
    // Update controls
    controls.update();
    
    // Update animation mixer
    if (mixer) {
        mixer.update(0.016); // ~60fps
    }
    
    // Detect pose and update character
    detectPose().then((pose) => {
        if (pose) {
            drawSkeleton(pose);
            applyPoseToRig(pose);
        }
    });
    
    // Render scene
    renderer.render(scene, camera);
}

// Show error message
function showError(message) {
    loadingElement.style.display = 'none';
    errorElement.style.display = 'block';
    errorMessageElement.textContent = message;
}

// Initialize the application when the page loads
window.addEventListener('DOMContentLoaded', init);