const AWS = require("aws-sdk");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Local development: set LOCAL_STORAGE_DIR to keep uploads on disk instead of S3.
const LOCAL_DIR = process.env.LOCAL_STORAGE_DIR;
const CONTENT_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".pdf": "application/pdf" };
const localPath = (bucketName, key) => path.join(LOCAL_DIR, path.basename(bucketName || "default"), path.basename(key));

// Credentials come from the environment. When they are not set, the SDK falls
// back to its default chain (for example an IAM role on EC2/ECS).
const s3Config = { region: process.env.AWS_REGION };
if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
  s3Config.accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  s3Config.secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
}
const s3 = new AWS.S3(s3Config);
const s3Upload = async (file,bucketName) => {
  if(!file) throw new Error("No file found!");
  let fileName=`${Date.now()}-${crypto.randomBytes(6).toString("hex")}${path.extname(file.originalname || "").toLowerCase().replace(/[^.a-z0-9]/g, "")}`;
  const params = {
    Bucket: bucketName,
    Key: fileName,
    Body: file.buffer,
    ContentType: file.mimetype,
  };
  try{
  if (LOCAL_DIR) {
    const target = localPath(bucketName, fileName);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, file.buffer);
    return fileName;
  }
  const stored =await s3.upload(params).promise();
  return fileName;
  }
  catch(err){
    console.log(err)
    throw new Error(err.message);
  }
};
const s3Download = async (fileKey,bucketName) =>{
  const params = {
    Bucket: bucketName,
    Key: fileKey
  };
  try{
  if (LOCAL_DIR) {
    const Body = await fs.promises.readFile(localPath(bucketName, fileKey));
    return { Body, ContentType: CONTENT_TYPES[path.extname(fileKey).toLowerCase()] || "application/octet-stream" };
  }
  return await s3.getObject(params).promise();
  }
  catch(err){
    throw new Error("File not found.");
  }
}
const s3Delete = async (fileKey, bucketName) => {
  if (LOCAL_DIR) return fs.promises.rm(localPath(bucketName, fileKey), { force: true });
  return s3.deleteObject({ Bucket: bucketName, Key: fileKey }).promise();
};
const s3ListAllKeys = async (bucketName, prefix) => {
  const keys = [];
  let ContinuationToken = undefined;
  do {
    const params = { Bucket: bucketName };
    if (prefix) params.Prefix = prefix;
    if (ContinuationToken) params.ContinuationToken = ContinuationToken;
    const resp = await s3.listObjectsV2(params).promise();
    if (resp && resp.Contents) {
      for (const obj of resp.Contents) {
        if (obj && obj.Key) keys.push(obj.Key);
      }
    }
    ContinuationToken = resp.IsTruncated ? resp.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return keys;
};

const s3FileExists = async (s3Link, bucketName) => {
  if (!s3Link) return false;
  
  try {
    // Extract the key from the S3 link
    const key = s3Link.split('/').pop();
    
    const params = {
      Bucket: bucketName,
      Key: key
    };
    
    await s3.headObject(params).promise();
    return true;
  } catch (error) {
    if (error.statusCode === 404) {
      return false;
    }
    console.error(`Error checking S3 file ${s3Link}:`, error.message);
    return false;
  }
}

module.exports = { s3Upload, s3Download, s3Delete, s3FileExists,s3ListAllKeys };

