'use strict';

let gl;
let surface;
let shProgram;
let shProgramWebCam;
let spaceball;
let stereoCam;

let iTextureWebCam = -1;
let video;

let orientationMatrix = null;
let ws = null;
let wsConnected = false;

function ShaderProgram(name, program) {
    this.name = name;
    this.prog = program;

    this.iAttribVertex = -1;
    this.iAttribTexCoord = -1;
    this.iColor = -1;
    this.iModelViewMatrix = -1;
    this.iProjectionMatrix = -1;
    this.iSampler = -1;

    this.Use = function() {
        gl.useProgram(this.prog);
    }
}


function mat4Multiply(A, B) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 4; row++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) {
                sum += A[k * 4 + row] * B[col * 4 + k];
            }
            out[col * 4 + row] = sum;
        }
    }
    return out;
}


function rotationMatrixFromZXY(azimuth, pitch, roll) {
    const cZ = Math.cos(azimuth), sZ = Math.sin(azimuth);
    const cX = Math.cos(pitch),   sX = Math.sin(pitch);
    const cY = Math.cos(roll),    sY = Math.sin(roll);

    // Rz — rotation about Z axis (azimuth)
    // column-major layout: Rz[col*4 + row]
    const Rz = new Float32Array([
         cZ,  sZ,  0,  0,   // col 0
        -sZ,  cZ,  0,  0,   // col 1
          0,   0,  1,  0,   // col 2
          0,   0,  0,  1    // col 3
    ]);

    // Rx — rotation about X axis (pitch)
    const Rx = new Float32Array([
        1,   0,   0,  0,   // col 0
        0,  cX,  sX,  0,   // col 1
        0, -sX,  cX,  0,   // col 2
        0,   0,   0,  1    // col 3
    ]);

    // Ry — rotation about Y axis (roll)
    const Ry = new Float32Array([
         cY,  0, -sY,  0,  // col 0
          0,  1,   0,  0,  // col 1
         sY,  0,  cY,  0,  // col 2
          0,  0,   0,  1   // col 3
    ]);

    return mat4Multiply(mat4Multiply(Rz, Rx), Ry);
}

function connectWebSocket(ip, port) {
    const url = `ws://${ip}:${port}/sensor/connect?type=android.sensor.orientation`;
    updateWsStatus('Connecting…', '#fdbb2d');

    if (ws) {
        ws.onclose = null;
        ws.close();
    }

    ws = new WebSocket(url);

    ws.onopen = () => {
        wsConnected = true;
        updateWsStatus('Connected ✓', '#4cff72');
    };

    ws.onmessage = (evt) => {
        try {
            const data = JSON.parse(evt.data);
            if (data.values && data.values.length >= 3) {
                const azimuth = data.values[0] * Math.PI / 180;  // Z
                const pitch   = data.values[1] * Math.PI / 180;  // X
                const roll    = data.values[2] * Math.PI / 180;  // Y
                orientationMatrix = rotationMatrixFromZXY(azimuth, pitch, roll);
            }
        } catch(e) { /* ignore parse errors */ }
    };

    ws.onerror = () => {
        updateWsStatus('Error – check IP/port', '#ff4c4c');
        wsConnected = false;
    };

    ws.onclose = () => {
        wsConnected = false;
        updateWsStatus('Disconnected', '#aaa');
    };
}

/** Convert unit quaternion to column-major 4x4 rotation matrix */
function quatToMatrix(x, y, z, w) {
    const m = new Float32Array(16);
    const x2=x+x, y2=y+y, z2=z+z;
    const xx=x*x2, xy=x*y2, xz=x*z2;
    const yy=y*y2, yz=y*z2, zz=z*z2;
    const wx=w*x2, wy=w*y2, wz=w*z2;

    m[0]=1-(yy+zz); m[1]=xy+wz;     m[2]=xz-wy;     m[3]=0;
    m[4]=xy-wz;     m[5]=1-(xx+zz); m[6]=yz+wx;     m[7]=0;
    m[8]=xz+wy;     m[9]=yz-wx;     m[10]=1-(xx+yy);m[11]=0;
    m[12]=0;        m[13]=0;        m[14]=0;         m[15]=1;
    return m;
}

function updateWsStatus(text, color) {
    const el = document.getElementById('wsStatus');
    if (el) { el.textContent = text; el.style.color = color; }
}

function draw() {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Draw webcam background
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
    shProgramWebCam.Use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, iTextureWebCam);
    gl.uniform1i(shProgramWebCam.iSampler, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    shProgram.Use();

    // Choose rotation source: phone orientation OR trackball
    let modelView;
    if (orientationMatrix) {
        modelView = orientationMatrix;
    } else {
        modelView = spaceball.getViewMatrix();
    }

    let initialRotation  = m4.axisRotation([0.577, 0.577, 0.577], 0.5);
    let translateToOrigin = m4.translation(0, 0, -12);

    const colorPolygon = new Float32Array([0.7, 0.3, 0.3, 0.9]);
    const colorEdge    = new Float32Array([1.0, 1.0, 1.0, 0.8]);

    // LEFT EYE (Red)
    let matrLeftFrustum = stereoCam.calcLeftFrustum();
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, matrLeftFrustum);

    let translateLeftEye = m4.translation(stereoCam.eyeSeparation/2, 0, 0);
    let matAccum0 = m4.multiply(initialRotation, modelView);
    let matAccum1 = m4.multiply(translateLeftEye, matAccum0);
    let matAccum2 = m4.multiply(translateToOrigin, matAccum1);
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum2);

    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 0);
    gl.colorMask(true, false, false, true);
    gl.uniform4fv(shProgram.iColor, colorPolygon);
    surface.Draw();
    gl.uniform4fv(shProgram.iColor, colorEdge);
    surface.DrawWireframe();

    // RIGHT EYE (Cyan)
    gl.clear(gl.DEPTH_BUFFER_BIT);
    let matrRightFrustum = stereoCam.calcRightFrustum();
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, matrRightFrustum);

    let translateRightEye = m4.translation(-stereoCam.eyeSeparation/2, 0, 0);
    matAccum0 = m4.multiply(initialRotation, modelView);
    matAccum1 = m4.multiply(translateRightEye, matAccum0);
    matAccum2 = m4.multiply(translateToOrigin, matAccum1);
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum2);

    gl.colorMask(false, true, true, true);
    const colorPolygonRight = new Float32Array([0.3, 0.6, 0.6, 0.9]);
    const colorEdgeRight    = new Float32Array([0.8, 1.0, 1.0, 0.8]);
    gl.uniform4fv(shProgram.iColor, colorPolygonRight);
    surface.Draw();
    gl.uniform4fv(shProgram.iColor, colorEdgeRight);
    surface.DrawWireframe();

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
}

function initGL() {
    let prog = createProgram(gl, vertexShaderSource, fragmentShaderSource);
    shProgram = new ShaderProgram('Basic', prog);
    shProgram.Use();
    shProgram.iAttribVertex    = gl.getAttribLocation(prog, "vertex");
    shProgram.iModelViewMatrix = gl.getUniformLocation(prog, "ModelViewMatrix");
    shProgram.iProjectionMatrix= gl.getUniformLocation(prog, "ProjectionMatrix");
    shProgram.iColor           = gl.getUniformLocation(prog, "color");

    let progWebCam = createProgram(gl, vertexShaderWebCamSource, fragmentShaderWebCamSource);
    shProgramWebCam = new ShaderProgram('WebCam', progWebCam);
    shProgramWebCam.Use();
    shProgramWebCam.iSampler = gl.getUniformLocation(progWebCam, "video");

    surface = new Model('AstroidalTorus');
    surface.CreateAstroidalTorus(2.0, 0.8, 60, 60);

    stereoCam = new StereoCamera(0.7, 14.0, 1.3, 0.4, 8.0, 20.0);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

function createProgram(gl, vShader, fShader) {
    let vsh = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vsh, vShader);
    gl.compileShader(vsh);
    if (!gl.getShaderParameter(vsh, gl.COMPILE_STATUS))
        throw new Error("Error in vertex shader: " + gl.getShaderInfoLog(vsh));

    let fsh = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fsh, fShader);
    gl.compileShader(fsh);
    if (!gl.getShaderParameter(fsh, gl.COMPILE_STATUS))
        throw new Error("Error in fragment shader: " + gl.getShaderInfoLog(fsh));

    let prog = gl.createProgram();
    gl.attachShader(prog, vsh);
    gl.attachShader(prog, fsh);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
        throw new Error("Link error: " + gl.getProgramInfoLog(prog));
    return prog;
}

function updateParameters() {
    stereoCam.eyeSeparation       = parseFloat(document.getElementById('eyeSeparation').value);
    stereoCam.FOV                 = parseFloat(document.getElementById('fov').value);
    stereoCam.nearClippingDistance= parseFloat(document.getElementById('nearClipping').value);
    stereoCam.convergence         = parseFloat(document.getElementById('convergence').value);
    draw();
}

function init() {
    let canvas;
    try {
        canvas = document.getElementById("webglcanvas");
        gl = canvas.getContext("webgl2");
        if (!gl) throw "Browser does not support WebGL";
    } catch(e) {
        document.getElementById("canvas-holder").innerHTML = "<p>Sorry, could not get a WebGL graphics context.</p>";
        return;
    }
    try { initGL(); }
    catch(e) {
        document.getElementById("canvas-holder").innerHTML = "<p>Sorry, could not initialize WebGL: " + e + "</p>";
        return;
    }

    video = document.createElement('video');
    video.autoplay = true;
    video.playsinline = true;

    navigator.mediaDevices.getUserMedia({video: true})
        .then(stream => {
            video.srcObject = stream;
            let track = stream.getVideoTracks()[0];
            let settings = track.getSettings();
            iTextureWebCam = CreateWebCamTexture(settings.width, settings.height);
            video.play();
        })
        .catch(err => {
            console.log(err.name + ": " + err.message);
            iTextureWebCam = CreateFallbackTexture();
        });

    setInterval(draw, 33);
    spaceball = new TrackballRotator(canvas, draw, 0);
    draw();
}

function CreateFallbackTexture() {
    let tid = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tid);
    const w=64, h=64, px=new Uint8Array(w*h*4);
    for (let i=0;i<w;i++) for (let j=0;j<h;j++) {
        let idx=(i+j*w)*4, e=(i+j)%2===0;
        px[idx]=e?100:150; px[idx+1]=e?100:150; px[idx+2]=e?150:200; px[idx+3]=255;
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,px);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    return tid;
}

function deg2rad(angle) { return angle * Math.PI / 180; }