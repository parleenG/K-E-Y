import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction } from '../db/pool.js';
import { createAllowedOrigins, isAllowedOrigin } from '../security/origin-policy.js';

export function createAccountRouter({production=false,webOrigin='http://localhost:5173',databaseContext={withUserTransaction}}={}) {
  const router=Router();
  const allowedOrigins=createAllowedOrigins(webOrigin,production);
  const authenticate=createAuthMiddleware({production,databaseContext});
  router.get('/consents',authenticate,async(req,res,next)=>{
    try {
      if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to view consent preferences.'}});
      const latest=await databaseContext.withUserTransaction(req.auth.userId,async(db)=>{
        const result=await db.query(
          'SELECT DISTINCT ON (document_type) id,document_type,document_version,granted,lawful_basis,created_at FROM account_consents WHERE user_id=$1 ORDER BY document_type,created_at DESC,id DESC',
          [req.auth.userId]
        );
        return Object.fromEntries(result.rows.map((row)=>[row.document_type,row]));
      });
      res.setHeader('Cache-Control','no-store');
      return res.json({latest});
    } catch(error) { return next(error); }
  });

  router.post('/consents',authenticate,async(req,res,next)=>{
    try {
      if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
      if(!isAllowedOrigin(req.get('origin'),allowedOrigins,production)) return res.status(403).json({error:{code:'ORIGIN_NOT_ALLOWED',message:'Request origin is not allowed.'}});
      const {documentType,granted,lawfulBasis}=req.body||{};
      if(!['terms_and_privacy_bundle','marketing_communications','optional_telemetry'].includes(documentType)
        ||typeof granted!=='boolean'
        ||!['contract','consent'].includes(lawfulBasis)) {
        return res.status(400).json({error:{code:'INVALID_CONSENT',message:'Consent details are invalid.'}});
      }
      if(documentType==='terms_and_privacy_bundle'&&(!granted||lawfulBasis!=='contract')) {
        return res.status(400).json({error:{code:'TERMS_REQUIRED',message:'Terms and Privacy acceptance is required.'}});
      }
      if(documentType!=='terms_and_privacy_bundle'&&lawfulBasis!=='consent') {
        return res.status(400).json({error:{code:'INVALID_LAWFUL_BASIS',message:'Optional preferences require consent.'}});
      }
      const version='2026.1.0';
      const record=await databaseContext.withUserTransaction(req.auth.userId,async(db)=>{
        const result=await db.query(
          'INSERT INTO account_consents (id,user_id,document_type,document_version,granted,lawful_basis) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,document_type,document_version,granted,lawful_basis,created_at',
          [randomUUID(),req.auth.userId,documentType,version,granted,lawfulBasis]
        );
        return result.rows[0];
      });
      res.setHeader('Cache-Control','no-store');
      return res.status(201).json({consent:record});
    } catch(error) { return next(error); }
  });
  return router;
}
