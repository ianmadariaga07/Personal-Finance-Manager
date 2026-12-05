import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum KyroBoxType {
  TURBO = 'TURBO',
  NORMAL = 'NORMAL',
}

@Entity('kyro_boxes')
export class KyroBox {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 60 })
  name: string;

  @Column({
    type: 'enum',
    enum: KyroBoxType,
    default: KyroBoxType.NORMAL,
  })
  type: KyroBoxType;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  balance: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 7.0 })
  baseRate: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 7.0 })
  annualRate: number;

  @Column({ type: 'int', default: 0 })
  freezeMonths: number;

  @Column({ type: 'timestamp', nullable: true })
  frozenUntil: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  investedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @DeleteDateColumn()
  deletedAt: Date | null;

  @ManyToOne(() => User, (user) => user.kyroBoxes, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;
}
