import { MigrationInterface, QueryRunner } from 'typeorm';

export class RequireKeyDeveloper1797420783000 implements MigrationInterface {
  name = 'RequireKeyDeveloper1797420783000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // a test key issued before the first developer account; in another database id 1 may be a real key
    await queryRunner.query(
      `DELETE FROM "api_keys" WHERE "id" = 1 AND "developer_id" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "api_keys" ALTER COLUMN "developer_id" SET NOT NULL`,
    );
  }

  // the deleted key is not restored
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "api_keys" ALTER COLUMN "developer_id" DROP NOT NULL`,
    );
  }
}
