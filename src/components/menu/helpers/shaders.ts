export const discVertShaderSource = `#version 300 es

uniform mat4 uWorldMatrix;
uniform mat4 uViewMatrix;
uniform mat4 uProjectionMatrix;
uniform vec3 uCameraPosition;

in vec3 aModelPosition;
in vec3 aModelNormal; // not currently used, but reserved
in vec2 aModelUvs;
in mat4 aInstanceMatrix;

out vec2 vUvs;
out float vAlpha;
flat out int vInstanceId;
flat out int vVisible;

#define PI 3.141593

vec4 projectPhotoVertex(vec3 modelPosition) {
    vec4 worldPosition = uWorldMatrix * aInstanceMatrix * vec4(modelPosition, 1.);

    // center of the disc in world space
    vec3 centerPos = (uWorldMatrix * aInstanceMatrix * vec4(0., 0., 0., 1.)).xyz;
    float radius = length(centerPos.xyz);

    // move the vertex back to the overall sphere
    worldPosition.xyz = radius * normalize(worldPosition.xyz);

    return uProjectionMatrix * uViewMatrix * worldPosition;
}

bool insideViewport(vec4 clipPosition) {
    return clipPosition.w > 0. &&
        abs(clipPosition.x) <= clipPosition.w &&
        abs(clipPosition.y) <= clipPosition.w &&
        abs(clipPosition.z) <= clipPosition.w;
}

void main() {
    gl_Position = projectPhotoVertex(aModelPosition);
    // Hide the whole photo until every corner fits inside the canvas.
    vVisible = insideViewport(projectPhotoVertex(vec3(-1., -1., 0.))) &&
        insideViewport(projectPhotoVertex(vec3(1., -1., 0.))) &&
        insideViewport(projectPhotoVertex(vec3(1., 1., 0.))) &&
        insideViewport(projectPhotoVertex(vec3(-1., 1., 0.))) ? 1 : 0;

    vec3 centerPos = (uWorldMatrix * aInstanceMatrix * vec4(0., 0., 0., 1.)).xyz;
    vAlpha = smoothstep(0.5, 1., normalize(centerPos).z) * .9 + .1;
    vUvs = aModelUvs;
    vInstanceId = gl_InstanceID;
}
`;

export const discFragShaderSource = `#version 300 es
precision highp float;

uniform sampler2D uTex;
uniform int uItemCount;
uniform int uAtlasSize;

out vec4 outColor;

in vec2 vUvs;
in float vAlpha;
flat in int vInstanceId;
flat in int vVisible;

void main() {
    if (vVisible == 0) discard;
    // Calculate which item to display based on instance ID
    int itemIndex = vInstanceId % uItemCount;
    int cellsPerRow = uAtlasSize;
    int cellX = itemIndex % cellsPerRow;
    int cellY = itemIndex / cellsPerRow;
    vec2 cellSize = vec2(1.0) / vec2(float(cellsPerRow));
    vec2 cellOffset = vec2(float(cellX), float(cellY)) * cellSize;

    // Get texture dimensions and calculate aspect ratio
    ivec2 texSize = textureSize(uTex, 0);
    float imageAspect = float(texSize.x) / float(texSize.y);
    float containerAspect = 1.0; // Assuming square container

    // Calculate cover scale factor
    float scale = max(imageAspect / containerAspect,
                     containerAspect / imageAspect);

    // Rotate 180 degrees and adjust UVs for cover
    vec2 st = 1.0 - vUvs; // 180 degree rotation
    st = (st - 0.5) * scale + 0.5;

    // Clamp coordinates to prevent repeating
    st = clamp(st, 0.0, 1.0);

    // Map to the correct cell in the atlas
    st = st * cellSize + cellOffset;

    outColor = texture(uTex, st);
    if (outColor.a < 0.01) discard;
    outColor.a *= vAlpha;
}
`;
