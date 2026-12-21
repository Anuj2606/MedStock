import { touchData } from './cache.js';

const QUERY_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'replaceOne'];

/** Mongoose plugin: any write bumps the owner's data version so cached answers refresh. */
export function invalidateOnWrite(schema) {
  schema.post('save', function afterSave(document) {
    touchData(document?.userId);
  });
  schema.post('insertMany', (documents) => {
    for (const document of documents || []) touchData(document?.userId);
  });
  for (const operation of QUERY_OPS) {
    schema.post(operation, function afterQuery() {
      touchData(this.getQuery?.().userId);
    });
  }
}
