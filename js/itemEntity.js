import * as THREE from './three.module.js';
import {
  getTextureKeyForBlockId,
  texturePaths,
  BLOCK_GRASS,
  BLOCK_WOOD,
  BLOCK_LEAVES,
  BLOCK_GRASS_SNOW,
  BLOCK_CACTUS,
  BLOCK_MELON_BLOCK,
  BLOCK_PURPUR_PILLAR
} from './chunkManager.js';
import { COLORS } from './config.js';

export default class ItemEntity {
  constructor(blockId, x, y, z, cm) {
    this.blockId = blockId;
    this.position = new THREE.Vector3(x, y, z);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.cm = cm;
    this.lifetime = 0;
    this.maxLifetime = 300; // 5 minutes in seconds
    this.size = 0.25; // item cube is 1/4 block size
    this.gravity = 25; // blocks per second squared
    this.onGround = false;

    // Create mesh for rendering
    this.mesh = this._createMesh();
  }

  _createMesh() {
    const key = getTextureKeyForBlockId(this.blockId);
    const texturePath = (key && texturePaths[key]) ? texturePaths[key] : null;
    
    const geometry = new THREE.BoxGeometry(this.size, this.size, this.size);
    let material;

    const createMaterial = (path, color = null) => {
      const texture = new THREE.TextureLoader().load(path);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      const options = { map: texture };
      if (color !== null) options.color = color;
      return new THREE.MeshPhongMaterial(options);
    };

    material = this._createFaceMaterials(createMaterial);

    if (!material && this.blockId === BLOCK_LEAVES) {
      material = createMaterial(texturePaths.oakLeaves, COLORS.leaves);
    } else if (!material && texturePath) {
      material = createMaterial(texturePath);
    } else if (!material) {
      material = new THREE.MeshPhongMaterial({ color: 0x888888 });
    }
    
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(this.position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _createFaceMaterials(createMaterial, texturePath) {
    const faceLayout = {
      [BLOCK_GRASS]: [
        'grassSide', 'grassSide', 'grassTop', 'dirt', 'grassSide', 'grassSide'
      ],
      [BLOCK_GRASS_SNOW]: [
        'grassSnowSide', 'grassSnowSide', 'snow', 'dirt', 'grassSnowSide', 'grassSnowSide'
      ],
      [BLOCK_WOOD]: [
        'oakSide', 'oakSide', 'oakTop', 'oakTop', 'oakSide', 'oakSide'
      ],
      [BLOCK_CACTUS]: Array(6).fill('cactus'),
      [BLOCK_MELON_BLOCK]: [
        'melonBlock', 'melonBlock', 'melonTop', 'melonTop', 'melonBlock', 'melonBlock'
      ],
      [BLOCK_PURPUR_PILLAR]: [
        'purpurPillar', 'purpurPillar', 'purpurPillarTop', 'purpurPillarTop', 'purpurPillar', 'purpurPillar'
      ]
    };

    const keys = faceLayout[this.blockId];
    if (!keys) return null;

    const materials = keys.map((key, faceIndex) => {
      const path = texturePaths[key];
      if (!path) return null;

      if (this.blockId === BLOCK_GRASS && faceIndex === 2) {
        return createMaterial(path, COLORS.grassTop);
      }
      if (this.blockId === BLOCK_CACTUS) {
        return createMaterial(path, COLORS.cactus);
      }
      return createMaterial(path);
    });

    return materials.every(Boolean) ? materials : null;
  }

  _isSolidSupportBlock(blockId) {
    // Air and water do not support items. All other block IDs are solid for this check.
    return blockId !== 0 && blockId !== 4;
  }

  _hasSupportUnderFootprint(blockY) {
    const inset = this.size * 0.35;
    const sampleOffsets = [
      [-inset, -inset], [inset, -inset],
      [-inset, inset], [inset, inset]
    ];

    for (const [offsetX, offsetZ] of sampleOffsets) {
      const blockId = this.cm.getBlockAtWorld(
        this.position.x + offsetX,
        blockY + 0.5,
        this.position.z + offsetZ
      );
      if (this._isSolidSupportBlock(blockId)) return true;
    }

    return false;
  }

  _getGroundSupport() {
    const bottomY = this.position.y - this.size / 2;
    if (bottomY <= 0) return 0;

    const blockY = Math.floor(bottomY - 0.001);
    if (!this._hasSupportUnderFootprint(blockY)) return null;

    const topY = blockY + 1;
    return Math.abs(bottomY - topY) <= 0.05 ? topY : null;
  }

  _findSupportCrossed(previousBottomY, newBottomY) {
    const epsilon = 0.001;
    const highestBlockY = Math.floor(previousBottomY - epsilon);
    const lowestBlockY = Math.floor(newBottomY - epsilon);

    for (let blockY = highestBlockY; blockY >= lowestBlockY; blockY--) {
      const topY = blockY + 1;
      if (previousBottomY >= topY - epsilon && newBottomY <= topY + epsilon) {
        if (this._hasSupportUnderFootprint(blockY)) return topY;
      }
    }

    return null;
  }

  update(dt, playerAABB) {
    if (this.onGround) {
      const supportTop = this._getGroundSupport();
      if (supportTop === null) {
        this.onGround = false;
      } else {
        this.position.y = supportTop + this.size / 2;
        this.velocity.y = 0;
      }
    }

    if (!this.onGround) {
      this.velocity.y -= this.gravity * dt;

      const previousBottomY = this.position.y - this.size / 2;
      this.position.add(this.velocity.clone().multiplyScalar(dt));
      const newBottomY = this.position.y - this.size / 2;

      if (newBottomY <= 0) {
        this.position.y = this.size / 2;
        this.velocity.y = 0;
        this.onGround = true;
      } else {
        const supportTop = this._findSupportCrossed(previousBottomY, newBottomY);
        if (supportTop !== null) {
          this.position.y = supportTop + this.size / 2;
          this.velocity.y = 0;
          this.onGround = true;
        }
      }
    }

    // Friction when on ground
    if (this.onGround) {
      this.velocity.x *= 0.95;
      this.velocity.z *= 0.95;
    }

    // Update mesh position
    this.mesh.position.copy(this.position);

    // Update lifetime
    this.lifetime += dt;

    // Check if picked up (within ~0.8 blocks of player center)
    if (playerAABB) {
      const pickupPadding = 0.35;
      const itemMinX = this.position.x - this.size / 2;
      const itemMaxX = this.position.x + this.size / 2;
      const itemMinY = this.position.y - this.size / 2;
      const itemMaxY = this.position.y + this.size / 2;
      const itemMinZ = this.position.z - this.size / 2;
      const itemMaxZ = this.position.z + this.size / 2;

      const overlaps =
        itemMaxX >= playerAABB.minX - pickupPadding &&
        itemMinX <= playerAABB.maxX + pickupPadding &&
        itemMaxY >= playerAABB.minY - pickupPadding &&
        itemMinY <= playerAABB.maxY + pickupPadding &&
        itemMaxZ >= playerAABB.minZ - pickupPadding &&
        itemMinZ <= playerAABB.maxZ + pickupPadding;

      if (overlaps) return 'pickup';
    }

    // Check if despawned
    if (this.lifetime >= this.maxLifetime) {
      return 'despawn';
    }

    return null; // still active
  }

  dispose() {
    if (this.mesh && this.mesh.geometry) this.mesh.geometry.dispose();
    if (this.mesh && this.mesh.material) {
      const materials = Array.isArray(this.mesh.material)
        ? this.mesh.material
        : [this.mesh.material];
      for (const material of materials) {
        if (material.map) material.map.dispose();
        material.dispose();
      }
    }
  }
}
