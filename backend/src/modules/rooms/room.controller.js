import { withWebSeasonOffer } from "./webSeasonPricing.js";
import cloudinary from "../../config/cloudinary.js";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { assertImageSignature, assertVideoSignature, removeTemporaryMedia, safeMediaTitle } from "../../middlewares/uploads/mediaSecurity.js";

import {
  getPublicRoomsService,
  getAllRoomsService,
  getRoomByIdService,
  createRoomService,
  updateRoomService,
  deleteRoomService,
  addRoomImageService,
  addRoomImagesService,
  addRoomVideosService,
  deleteRoomImageService,
  deleteRoomVideoService,
} from "./room.service.js";
import {
  getPublicRoomCategoriesService,
  getPublicRoomCategoryBySlugService,
  updateRoomCategoryService,
} from "./roomCategory.service.js";

function uploadBufferToCloudinary(file, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(result);
      }
    );

    stream.end(file.buffer);
  });
}

function uploadDiskVideoToCloudinary(file, options) {
  return new Promise((resolve, reject) => {
    const upload = cloudinary.uploader.upload_stream(options, (error, result) =>
      error ? reject(error) : resolve(result)
    );
    const source = createReadStream(file.path);
    pipeline(source, upload).catch(reject);
  });
}

async function removeUploadedFiles(files, resourceType) {
  await Promise.allSettled(
    files.map((file) =>
      cloudinary.uploader.destroy(file.publicId, {
        resource_type: resourceType,
      })
    )
  );
}

export async function getPublicRoomsController(req, res, next) {
  try {
    const rooms = await getPublicRoomsService();
    res.json({ success: true, data: rooms });
  } catch (error) {
    next(error);
  }
}

export async function getPublicRoomCategoriesController(req, res, next) {
  try {
    const categories = await getPublicRoomCategoriesService();
    res.json({ success: true, data: categories.map(withWebSeasonOffer) });
  } catch (error) {
    next(error);
  }
}

export async function getPublicRoomCategoryBySlugController(req, res, next) {
  try {
    const category = await getPublicRoomCategoryBySlugService(req.params.slug);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Categoría de habitación no encontrada",
      });
    }

    return res.json({ success: true, data: withWebSeasonOffer(category) });
  } catch (error) {
    next(error);
  }
}

export async function updateRoomCategoryController(req, res, next) {
  try {
    const category = await updateRoomCategoryService(
      req.params.slug,
      req.body
    );

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Categoría de habitación no encontrada",
      });
    }

    return res.json({
      success: true,
      message: "Categoría actualizada correctamente",
      data: category,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAllRoomsController(req, res, next) {
  try {
    const rooms = await getAllRoomsService();
    res.json({ success: true, data: rooms });
  } catch (error) {
    next(error);
  }
}

export async function getRoomByIdController(req, res, next) {
  try {
    const room = await getRoomByIdService(req.params.id);

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Habitación no encontrada",
      });
    }

    return res.json({ success: true, data: room });
  } catch (error) {
    return next(error);
  }
}

export async function createRoomController(req, res, next) {
  try {
    const roomData = req.body;

    if (!roomData.name || !roomData.category_slug) {
      return res.status(400).json({
        success: false,
        message:
          "El nombre interno y la categoría son obligatorios para crear una habitación.",
      });
    }

    const room = await createRoomService(roomData);

    return res.status(201).json({
      success: true,
      message: "Habitación creada correctamente",
      data: room,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateRoomController(req, res, next) {
  try {
    const room = await updateRoomService(req.params.id, req.body);

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Habitación no encontrada",
      });
    }

    return res.json({
      success: true,
      message: "Habitación actualizada correctamente",
      data: room,
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteRoomController(req, res, next) {
  try {
    const deletedRoom = await deleteRoomService(req.params.id);

    if (!deletedRoom) {
      return res.status(404).json({
        success: false,
        message: "Habitación no encontrada",
      });
    }

    return res.json({
      success: true,
      message: "Habitación eliminada correctamente",
      data: deletedRoom,
    });
  } catch (error) {
    return next(error);
  }
}

// Conserva el botón existente para cambiar la portada con una sola foto.
export async function uploadRoomImageController(req, res, next) {
  let uploadedImage = null;

  try {
    const { id } = req.params;

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Debes seleccionar una imagen",
      });
    }

    const room = await getRoomByIdService(id);

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Habitación no encontrada",
      });
    }

    assertImageSignature(req.file);
    const result = await uploadBufferToCloudinary(req.file, {
      folder: `casa-huespedes-pimentel/rooms/${id}/images`,
      resource_type: "image",
      use_filename: false,
      unique_filename: true,
      overwrite: false,
    });

    uploadedImage = {
      publicId: result.public_id,
      url: result.secure_url,
    };

    const savedImage = await addRoomImageService(
      id,
      result.secure_url,
      result.public_id,
      true
    );

    return res.status(201).json({
      success: true,
      message: "Portada actualizada correctamente",
      data: {
        image: savedImage,
        image_url: result.secure_url,
      },
    });
  } catch (error) {
    if (uploadedImage) {
      await removeUploadedFiles([uploadedImage], "image");
    }

    return next(error);
  }
}

// Recibe varias fotos elegidas desde la PC.
export async function uploadRoomImagesController(req, res, next) {
  const uploadedImages = [];

  try {
    const { id } = req.params;
    const files = Array.isArray(req.files) ? req.files : [];

    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Debes seleccionar una o más fotos",
      });
    }

    const room = await getRoomByIdService(id);

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Habitación no encontrada",
      });
    }

    files.forEach(assertImageSignature);
    for (const file of files) {
      const result = await uploadBufferToCloudinary(file, {
        folder: `casa-huespedes-pimentel/rooms/${id}/images`,
        resource_type: "image",
        use_filename: false,
        unique_filename: true,
        overwrite: false,
      });

      uploadedImages.push({
        url: result.secure_url,
        publicId: result.public_id,
        title: safeMediaTitle(file.originalname),
        altText: `${room.name} - ${safeMediaTitle(file.originalname)}`,
      });
    }

    const savedImages = await addRoomImagesService(id, uploadedImages);

    return res.status(201).json({
      success: true,
      message: `${savedImages.length} foto(s) subida(s) correctamente`,
      data: savedImages,
    });
  } catch (error) {
    if (uploadedImages.length > 0) {
      await removeUploadedFiles(uploadedImages, "image");
    }

    return next(error);
  }
}

// Recibe varios videos elegidos desde la PC.
export async function uploadRoomVideosController(req, res, next) {
  const uploadedVideos = [];

  try {
    const { id } = req.params;
    const files = Array.isArray(req.files) ? req.files : [];

    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Debes seleccionar uno o más videos",
      });
    }

    const room = await getRoomByIdService(id);

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Habitación no encontrada",
      });
    }

    for (const file of files) await assertVideoSignature(file);
    for (const file of files) {
      const result = await uploadDiskVideoToCloudinary(file, {
        folder: `casa-huespedes-pimentel/rooms/${id}/videos`,
        resource_type: "video",
        use_filename: false,
        unique_filename: true,
        overwrite: false,
      });

      const posterUrl = cloudinary.url(result.public_id, {
        secure: true,
        resource_type: "video",
        format: "jpg",
        transformation: [{ start_offset: "0" }],
      });

      uploadedVideos.push({
        url: result.secure_url,
        publicId: result.public_id,
        title: safeMediaTitle(file.originalname),
        posterUrl,
      });
    }

    const savedVideos = await addRoomVideosService(id, uploadedVideos);

    return res.status(201).json({
      success: true,
      message: `${savedVideos.length} video(s) subido(s) correctamente`,
      data: savedVideos,
    });
  } catch (error) {
    if (uploadedVideos.length > 0) {
      await removeUploadedFiles(uploadedVideos, "video");
    }
    return next(error);
  } finally {
    await removeTemporaryMedia(req.files);
  }
}

async function destroyCloudinaryAsset(publicId, resourceType) {
  if (!publicId) return { deleted: false, reason: "missing_public_id" };

  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      invalidate: true,
    });

    return {
      deleted: result?.result === "ok" || result?.result === "not found",
      result: result?.result,
    };
  } catch (error) {
    console.error(
      `No se pudo eliminar ${publicId} de Cloudinary:`,
      error.message
    );

    return { deleted: false, reason: "cloudinary_error" };
  }
}

export async function deleteRoomImageController(req, res, next) {
  try {
    const deletedImage = await deleteRoomImageService(
      req.params.roomId,
      req.params.imageId
    );

    if (!deletedImage) {
      return res.status(404).json({
        success: false,
        message: "Foto no encontrada en esta habitación",
      });
    }

    const cloudinaryResult = await destroyCloudinaryAsset(
      deletedImage.public_id,
      "image"
    );

    return res.json({
      success: true,
      message: "Foto eliminada correctamente",
      data: {
        id: deletedImage.id,
        replacement_image_url: deletedImage.replacement_image_url,
        cloudinary_deleted: cloudinaryResult.deleted,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteRoomVideoController(req, res, next) {
  try {
    const deletedVideo = await deleteRoomVideoService(
      req.params.roomId,
      req.params.videoId
    );

    if (!deletedVideo) {
      return res.status(404).json({
        success: false,
        message: "Video no encontrado en esta habitación",
      });
    }

    const cloudinaryResult = await destroyCloudinaryAsset(
      deletedVideo.public_id,
      "video"
    );

    return res.json({
      success: true,
      message: "Video eliminado correctamente",
      data: {
        id: deletedVideo.id,
        replacement_video_url: deletedVideo.replacement_video_url,
        cloudinary_deleted: cloudinaryResult.deleted,
      },
    });
  } catch (error) {
    return next(error);
  }
}
