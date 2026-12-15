import {Router} from "express";
import {requireAdminAuth,requireAdminRole} from "../../middlewares/authMiddleware.js";
import {listInterests,setInterestStatus} from "./interest.service.js";
const router=Router();
router.use(requireAdminAuth,requireAdminRole);
router.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
const statuses=["collecting","new","in_attention","converted","closed"];
router.get("/",async(req,res,next)=>{
 try{
  const {id,status,limit,offset}=req.query;
  if((id&&!/^\d{1,18}$/.test(String(id)))||(status&&!statuses.includes(status)))return res.status(400).json({success:false,message:"Filtro inválido"});
  res.json({success:true,data:await listInterests({id,status,limit,offset})});
 }catch(e){next(e);}
});
router.patch("/:id",async(req,res,next)=>{
 try{
  if(!/^\d{1,18}$/.test(req.params.id))return res.status(400).json({success:false,message:"ID inválido"});
  res.json({success:true,data:await setInterestStatus(req.params.id,req.body?.status)});
 }catch(e){next(e);}
});
export default router;
