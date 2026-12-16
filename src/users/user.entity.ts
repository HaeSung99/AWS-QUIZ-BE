import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true, length: 255 })
  email: string;

  @Column({ length: 100 })
  name: string;

  /** 소셜 전용 계정은 null. 이메일 로그인에서는 비교하지 않는다. */
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  password: string | null;

  @Column({
    type: 'enum',
    enum: ['user', 'admin'],
    default: 'user',
  })
  role: 'user' | 'admin';

  @Column({ type: 'simple-json', nullable: true })
  solvedWorkbookIds: string[];

  @Column({ type: 'varchar', length: 20, nullable: true })
  targetCertificationType: string | null;

  /** bcrypt 해시 — 클라이언트가 보낸 refreshToken 원문과 compare로 세션 검증 */
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  refreshToken: string | null;

  @Column({ type: 'datetime', nullable: true, select: false })
  refreshTokenExpiresAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
