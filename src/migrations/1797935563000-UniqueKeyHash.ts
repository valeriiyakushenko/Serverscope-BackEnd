import { MigrationInterface, QueryRunner } from 'typeorm';

export class UniqueKeyHash1797935563000 implements MigrationInterface {
  name = 'UniqueKeyHash1797935563000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_57384430aa1959f4578046c9b8" ON "api_keys" ("key_hash")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_57384430aa1959f4578046c9b8"`);
  }
}
