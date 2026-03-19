function Model(name) {
    this.name = name;
    this.iVertexBuffer = gl.createBuffer();
    this.iIndexBuffer = gl.createBuffer();
    this.count = 0;
    this.type = gl.TRIANGLES;

    this.BufferData = function(vertices, indices) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW);
        gl.vertexAttribPointer(shProgram.iAttribVertex, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribVertex);

        if (indices) {
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STREAM_DRAW);
            this.count = indices.length;
        } else {
            this.count = vertices.length / 3;
        }
    }

    this.Draw = function() {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.vertexAttribPointer(shProgram.iAttribVertex, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribVertex);
        
        if (this.type === gl.TRIANGLES && this.iIndexBuffer) {
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
            gl.drawElements(this.type, this.count, gl.UNSIGNED_SHORT, 0);
        } else {
            gl.drawArrays(this.type, 0, this.count);
        }
    }

    this.DrawWireframe = function() {
        if (this.iIndexBuffer) {
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
            for (let p=0; p<this.count; p+=3)
                gl.drawElements(gl.LINE_LOOP, 3, gl.UNSIGNED_SHORT, p*2);
        }
    }

    // Astroidal Torus vertex calculation
    this.CreateAstroidalTorusVertex = function(R, r, u, v) {
        // Parametric equations for astroidal torus
        // x = (R + r * cos^3(v)) * cos(u)
        // y = (R + r * cos^3(v)) * sin(u)
        // z = r * sin^3(v)
        
        const x = (R + r * Math.cos(u)) * Math.cos(v);
        const y = (R + r * Math.cos(u)) * Math.sin(v);
        const z = r * Math.sin(u);
        
        return [x, y, z];
    }

    this.CreateAstroidalTorus = function(R, r, uSegments, vSegments) {
        let vertices = [];
        let indices = [];
        
        // Create vertices
        for (let i = 0; i <= uSegments; i++) {
            let u = (i / uSegments) * 2 * Math.PI;
            
            for (let j = 0; j <= vSegments; j++) {
                let v = (j / vSegments) * 2 * Math.PI;
                
                let vertex = this.CreateAstroidalTorusVertex(R, r, u, v);
                vertices.push(vertex[0], vertex[1], vertex[2]);
            }
        }
        
        // Create indices
        for (let i = 0; i < uSegments; i++) {
            for (let j = 0; j < vSegments; j++) {
                let a = i * (vSegments + 1) + j;
                let b = a + 1;
                let c = (i + 1) * (vSegments + 1) + j;
                let d = c + 1;
                
                // Two triangles per grid cell
                indices.push(a, b, c);
                indices.push(b, d, c);
            }
        }
        
        this.BufferData(new Float32Array(vertices), new Uint16Array(indices));
    }
}